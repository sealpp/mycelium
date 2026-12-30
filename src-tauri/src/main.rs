#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

struct RunningCodex {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
    thread_id: Option<String>,
    cwd: String,
}

impl Drop for RunningCodex {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

#[derive(Default)]
struct CodexState {
    process: Mutex<Option<RunningCodex>>,
    approval: Arc<ApprovalBroker>,
}

#[derive(Default)]
struct ApprovalBroker {
    pending: Mutex<Option<ApprovalView>>,
    decision: Mutex<Option<String>>,
    wake: Condvar,
}

impl ApprovalBroker {
    fn publish(&self, request: ApprovalView) -> Result<(), String> {
        *self.pending.lock().map_err(|_| "Codex approval state lock poisoned".to_owned())? = Some(request);
        *self.decision.lock().map_err(|_| "Codex approval decision lock poisoned".to_owned())? = None;
        Ok(())
    }

    fn wait_for_decision(&self) -> Result<String, String> {
        let mut decision = self.decision.lock().map_err(|_| "Codex approval decision lock poisoned".to_owned())?;
        while decision.is_none() {
            decision = self.wake.wait(decision).map_err(|_| "Codex approval wait failed".to_owned())?;
        }
        let choice = decision.take().unwrap_or_else(|| "decline".to_owned());
        *self.pending.lock().map_err(|_| "Codex approval state lock poisoned".to_owned())? = None;
        Ok(choice)
    }

    fn resolve(&self, decision: String) -> Result<(), String> {
        if !matches!(decision.as_str(), "accept" | "acceptForSession" | "decline" | "cancel") {
            return Err("未知的 Codex approval decision".to_owned());
        }
        let mut pending = self.pending.lock().map_err(|_| "Codex approval state lock poisoned".to_owned())?;
        if pending.is_none() {
            return Err("当前没有待处理的 approval".to_owned());
        }
        let mut slot = self.decision.lock().map_err(|_| "Codex approval decision lock poisoned".to_owned())?;
        *slot = Some(decision);
        pending.take();
        self.wake.notify_one();
        Ok(())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApprovalView {
    request_id: u64,
    kind: String,
    item_id: Option<String>,
    command: Option<String>,
    reason: Option<String>,
    cwd: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexStatus {
    connected: bool,
    thread_id: Option<String>,
    transport: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexStartResult {
    thread_id: String,
    recovered: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexEvidence {
    kind: &'static str,
    title: String,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodexTurnResult {
    answer: String,
    thread_id: String,
    turn_id: Option<String>,
    evidence: Vec<CodexEvidence>,
    recovered: bool,
}

fn value_string(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(ToOwned::to_owned)
}

fn nested_id(value: &Value) -> Option<String> {
    value_string(value, "id").or_else(|| value.get("thread").and_then(|thread| value_string(thread, "id")))
}

fn is_active_writer_error(error: &str) -> bool {
    error.to_lowercase().contains("already has an active writer")
}

fn evidence_from_item(item: &Value) -> Option<CodexEvidence> {
    let item_type = value_string(item, "type").unwrap_or_default();
    if item_type == "commandExecution" || item_type == "CommandExecution" {
        let command = value_string(item, "command").unwrap_or_else(|| "Codex command".to_owned());
        let output = value_string(item, "aggregatedOutput").unwrap_or_default();
        let exit = item.get("exitCode").and_then(Value::as_i64).map(|code| format!(" · exit {code}")).unwrap_or_default();
        return Some(CodexEvidence { kind: "command", title: command.chars().take(120).collect(), body: format!("{}{}", output.chars().take(400).collect::<String>(), exit) });
    }
    if item_type == "fileChange" || item_type == "FileChange" {
        let paths: Vec<String> = item.get("changes").and_then(Value::as_array).map(|changes| changes.iter().filter_map(|change| value_string(change, "path")).take(8).collect()).unwrap_or_default();
        let title = if paths.is_empty() { "文件变更".to_owned() } else { paths.join(", ") };
        let status = value_string(item, "status").unwrap_or_else(|| "更新".to_owned());
        return Some(CodexEvidence { kind: "file", title, body: format!("Codex {status} 了 {} 个文件", paths.len().max(1)) });
    }
    None
}

impl RunningCodex {
    fn cwd_for_thread(&self) -> String { self.cwd.clone() }
    fn send(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        writeln!(self.stdin, "{}", request).map_err(|error| format!("无法发送 Codex 请求: {error}"))?;
        self.stdin.flush().map_err(|error| format!("无法刷新 Codex 请求: {error}"))?;
        loop {
            let mut line = String::new();
            let size = self.stdout.read_line(&mut line).map_err(|error| format!("无法读取 Codex 响应: {error}"))?;
            if size == 0 { return Err("Codex app-server 已退出".to_owned()); }
            let message: Value = match serde_json::from_str(&line) { Ok(value) => value, Err(_) => continue };
            if message.get("id").and_then(Value::as_u64) != Some(id) { continue; }
            if let Some(error) = message.get("error") { return Err(value_string(error, "message").unwrap_or_else(|| "Codex 请求失败".to_owned())); }
            return Ok(message.get("result").cloned().unwrap_or(Value::Null));
        }
    }

    fn notify(&mut self, method: &str, params: Value) -> Result<(), String> {
        let request = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        writeln!(self.stdin, "{}", request).map_err(|error| format!("无法发送 Codex 通知: {error}"))?;
        self.stdin.flush().map_err(|error| format!("无法刷新 Codex 通知: {error}"))
    }

    fn initialize(&mut self) -> Result<(), String> {
        self.send("initialize", json!({ "clientInfo": { "name": "mycelium", "title": "Mycelium", "version": "0.1.0" }, "capabilities": { "experimentalApi": true } }))?;
        self.notify("initialized", json!({}))
    }

    fn turn(&mut self, thread_id: &str, prompt: &str, approval: Arc<ApprovalBroker>) -> Result<CodexTurnResult, String> {
        let request_id = self.next_id;
        self.next_id += 1;
        let request = json!({ "jsonrpc": "2.0", "id": request_id, "method": "turn/start", "params": { "threadId": thread_id, "input": [{ "type": "text", "text": prompt }] } });
        writeln!(self.stdin, "{}", request).map_err(|error| format!("无法发送 Codex turn: {error}"))?;
        self.stdin.flush().map_err(|error| format!("无法刷新 Codex turn: {error}"))?;
        let mut turn_id = None;
        let mut answer = String::new();
        let mut evidence = Vec::new();
        loop {
            let mut line = String::new();
            let size = self.stdout.read_line(&mut line).map_err(|error| format!("无法读取 Codex turn: {error}"))?;
            if size == 0 { return Err("Codex app-server 已退出".to_owned()); }
            let message: Value = match serde_json::from_str(&line) { Ok(value) => value, Err(_) => continue };
            if message.get("id").and_then(Value::as_u64) == Some(request_id) {
                if let Some(error) = message.get("error") { return Err(value_string(error, "message").unwrap_or_else(|| "Codex turn 失败".to_owned())); }
                turn_id = message.get("result").and_then(|result| value_string(result, "turnId")).or_else(|| message.get("result").and_then(|result| result.get("turn")).and_then(|turn| value_string(turn, "id")));
                continue;
            }
            if let Some(server_request_id) = message.get("id").and_then(Value::as_u64) {
                if let Some(method) = message.get("method").and_then(Value::as_str) {
                    if matches!(method, "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" | "item/tool/requestUserInput") {
                        let params = message.get("params").unwrap_or(&Value::Null);
                        let kind = match method {
                            "item/fileChange/requestApproval" => "fileChange",
                            "item/tool/requestUserInput" => "userInput",
                            _ => "command",
                        };
                        let view = ApprovalView {
                            request_id: server_request_id,
                            kind: kind.to_owned(),
                            item_id: value_string(params, "itemId"),
                            command: value_string(params, "command"),
                            reason: value_string(params, "reason"),
                            cwd: value_string(params, "cwd"),
                        };
                        approval.publish(view)?;
                        let choice = approval.wait_for_decision()?;
                        let response = json!({ "jsonrpc": "2.0", "id": server_request_id, "result": { "decision": choice } });
                        writeln!(self.stdin, "{}", response).map_err(|error| format!("无法发送 Codex approval: {error}"))?;
                        self.stdin.flush().map_err(|error| format!("无法刷新 Codex approval: {error}"))?;
                        continue;
                    }
                }
            }
            if message.get("method").and_then(Value::as_str) == Some("item/agentMessage/delta") {
                let params = message.get("params").unwrap_or(&Value::Null);
                if value_string(params, "threadId").as_deref() == Some(thread_id) { if let Some(delta) = value_string(params, "delta") { answer.push_str(&delta); } }
            }
            if message.get("method").and_then(Value::as_str) == Some("item/completed") {
                if let Some(item) = message.get("params").and_then(|params| params.get("item")) {
                    if let Some(item_evidence) = evidence_from_item(item) {
                        if !evidence.iter().any(|existing: &CodexEvidence| existing.title == item_evidence.title && existing.kind == item_evidence.kind) { evidence.push(item_evidence); }
                    }
                }
            }
            if message.get("method").and_then(Value::as_str) == Some("turn/completed") || message.get("method").and_then(Value::as_str) == Some("turn/failed") {
                let params = message.get("params").unwrap_or(&Value::Null);
                if value_string(params, "threadId").as_deref() == Some(thread_id) { turn_id = turn_id.or_else(|| value_string(params, "turnId")).or_else(|| params.get("turn").and_then(|turn| value_string(turn, "id"))); break; }
            }
        }
        Ok(CodexTurnResult { answer, thread_id: thread_id.to_owned(), turn_id, evidence, recovered: false })
    }
}

fn resolve_codex_binary() -> String {
    if let Ok(path) = std::env::var("MYCELIUM_CODEX_BIN") {
        if !path.trim().is_empty() { return path; }
    }
    if cfg!(windows) {
        let command = "$source = (Get-Command codex.exe -ErrorAction SilentlyContinue).Source; if (-not $source) { $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue; if ($package) { $source = Join-Path $package.InstallLocation 'app\\resources\\codex.exe' } }; $source";
        let mut lookup = Command::new("powershell.exe");
        lookup.args(["-NoProfile", "-Command", command]);
        #[cfg(windows)]
        lookup.creation_flags(0x08000000);
        if let Ok(output) = lookup.output() {
            let path = String::from_utf8_lossy(&output.stdout).trim().to_owned();
            if !path.is_empty() { return path; }
        }
        "codex.exe".to_owned()
    } else { "codex".to_owned() }
}

fn start_process(cwd: &str) -> Result<RunningCodex, String> {
    if !std::path::Path::new(cwd).is_dir() { return Err(format!("工作目录不存在: {cwd}")); }
    let binary = resolve_codex_binary();
    let mut command = Command::new(&binary);
    command.args(["app-server", "--stdio"]).current_dir(cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command.spawn().map_err(|error| format!("无法启动 Codex app-server ({binary}): {error}"))?;
    let stdin = child.stdin.take().ok_or_else(|| "Codex stdin 不可用".to_owned())?;
    let stdout = child.stdout.take().ok_or_else(|| "Codex stdout 不可用".to_owned())?;
    Ok(RunningCodex { child, stdin, stdout: BufReader::new(stdout), next_id: 1, thread_id: None, cwd: cwd.to_owned() })
}

#[tauri::command]
async fn pick_workspace(app: AppHandle) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_title("选择 Mycelium 工作目录").blocking_pick_folder().map(|path| path.to_string())).await.ok().flatten()
}

#[tauri::command]
fn codex_status(state: State<'_, Arc<CodexState>>) -> CodexStatus {
    let process = state.process.lock().expect("Codex state lock poisoned");
    CodexStatus { connected: process.is_some(), thread_id: process.as_ref().and_then(|process| process.thread_id.clone()), transport: "codex-app-server" }
}

#[tauri::command(rename_all = "camelCase")]
async fn codex_start(cwd: String, thread_id: Option<String>, model: Option<String>, state: State<'_, Arc<CodexState>>) -> Result<CodexStartResult, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || { let mut process = start_process(&cwd)?; process.initialize()?; let mut recovered = false; let result = match thread_id.as_deref() { Some(thread_id) if !thread_id.is_empty() => match process.send("thread/resume", json!({ "threadId": thread_id, "excludeTurns": true })) { Ok(result) => result, Err(error) if is_active_writer_error(&error) => { recovered = true; let mut params = json!({ "cwd": cwd }); if let Some(model) = model.filter(|value| !value.is_empty() && value != "auto") { params["model"] = Value::String(model); } process.send("thread/start", params)? }, Err(error) => return Err(error) }, _ => { let mut params = json!({ "cwd": cwd }); if let Some(model) = model.filter(|value| !value.is_empty() && value != "auto") { params["model"] = Value::String(model); } process.send("thread/start", params)? } }; let thread_id = nested_id(&result).ok_or_else(|| "Codex 没有返回 threadId".to_owned())?; process.thread_id = Some(thread_id.clone()); *state.process.lock().map_err(|_| "Codex state lock poisoned".to_owned())? = Some(process); Ok(CodexStartResult { thread_id, recovered }) }).await.map_err(|error| format!("Codex 启动任务失败: {error}"))?
}

#[tauri::command(rename_all = "camelCase")]
async fn codex_turn(thread_id: String, prompt: String, state: State<'_, Arc<CodexState>>) -> Result<CodexTurnResult, String> {
    let state = state.inner().clone();
    let approval = state.approval.clone();
    tauri::async_runtime::spawn_blocking(move || { let mut process = state.process.lock().map_err(|_| "Codex state lock poisoned".to_owned())?.take().ok_or_else(|| "Codex 尚未连接".to_owned())?; let result = match process.turn(&thread_id, &prompt, approval.clone()) { Ok(result) => result, Err(error) if is_active_writer_error(&error) => { let fresh = process.send("thread/start", json!({ "cwd": process.cwd_for_thread() })); let fresh = fresh?; let fresh_id = nested_id(&fresh).ok_or_else(|| "Codex 没有返回新的 threadId".to_owned())?; let mut retry = process.turn(&fresh_id, &prompt, approval)?; retry.thread_id = fresh_id; retry.recovered = true; retry }, Err(error) => return Err(error) }; *state.process.lock().map_err(|_| "Codex state lock poisoned".to_owned())? = Some(process); Ok(result) }).await.map_err(|error| format!("Codex turn 任务失败: {error}"))?
}

#[tauri::command]
fn codex_pending_approval(state: State<'_, Arc<CodexState>>) -> Option<ApprovalView> {
    state.approval.pending.lock().ok().and_then(|pending| pending.clone())
}

#[tauri::command]
fn codex_approval(decision: String, state: State<'_, Arc<CodexState>>) -> Result<(), String> {
    state.approval.resolve(decision)
}

#[tauri::command(rename_all = "camelCase")]
async fn codex_fork(thread_id: String, last_turn_id: String, state: State<'_, Arc<CodexState>>) -> Result<Value, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || { let mut process = state.process.lock().map_err(|_| "Codex state lock poisoned".to_owned())?.take().ok_or_else(|| "Codex 尚未连接".to_owned())?; let result = process.send("thread/fork", json!({ "threadId": thread_id, "lastTurnId": last_turn_id, "excludeTurns": true })); *state.process.lock().map_err(|_| "Codex state lock poisoned".to_owned())? = Some(process); result }).await.map_err(|error| format!("Codex fork 任务失败: {error}"))?
}

#[tauri::command]
fn desktop_info() -> serde_json::Value { serde_json::json!({ "host": "tauri", "nativeWorkspacePicker": true, "codexRuntime": "app-server" }) }

fn main() {
    tauri::Builder::default().manage(Arc::new(CodexState::default())).plugin(tauri_plugin_dialog::init()).invoke_handler(tauri::generate_handler![pick_workspace, desktop_info, codex_status, codex_start, codex_turn, codex_fork, codex_pending_approval, codex_approval]).run(tauri::generate_context!()).expect("error while running Mycelium");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    use std::time::Duration;

    #[test]
    fn approval_broker_round_trip_wakes_waiting_turn() {
        let broker = Arc::new(ApprovalBroker::default());
        broker
            .publish(ApprovalView {
                request_id: 7,
                kind: "command".to_owned(),
                item_id: Some("item-1".to_owned()),
                command: Some("echo test".to_owned()),
                reason: None,
                cwd: None,
            })
            .expect("publish approval");
        let waiting = broker.clone();
        let task = thread::spawn(move || waiting.wait_for_decision());
        thread::sleep(Duration::from_millis(10));
        broker.resolve("accept".to_owned()).expect("resolve approval");
        assert_eq!(task.join().expect("approval worker").expect("decision"), "accept");
        assert!(broker.pending.lock().expect("pending lock").is_none());
    }

    #[test]
    fn approval_broker_rejects_unknown_decision() {
        let broker = ApprovalBroker::default();
        broker
            .publish(ApprovalView {
                request_id: 8,
                kind: "command".to_owned(),
                item_id: None,
                command: None,
                reason: None,
                cwd: None,
            })
            .expect("publish approval");
        assert!(broker.resolve("maybe".to_owned()).is_err());
    }
}
