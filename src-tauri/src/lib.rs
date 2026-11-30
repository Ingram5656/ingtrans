//! 接线：把前端能调用的命令登记在这里。具体功能在各自的文件里。

mod deepseek;
mod groq;
mod haptics;
mod native_rec;
mod screen;

use tauri::ipc::{InvokeBody, Request};

/// 把一段声音交给 Groq 听写。
/// 声音放在请求体里（原始字节，不走 JSON，省得几 MB 的数组来回转换），
/// 其余参数放在请求头里，中文先用 encodeURIComponent 编码。
#[tauri::command]
async fn transcribe(request: Request<'_>) -> Result<groq::Transcript, String> {
    let audio = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => return Err("声音数据格式不对".into()),
    };
    let header = |name: &str| -> String {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode)
            .unwrap_or_default()
    };
    let opts = groq::Options {
        key: header("x-key"),
        language: header("x-language"),
        prompt: header("x-prompt"),
        filename: header("x-filename"),
    };
    groq::transcribe(audio, opts).await
}

/// 把一句或几句翻成另一种语言。target 是 "zh"（翻成中文，默认）或 "en"（中文课翻成英文）。
#[tauri::command]
async fn translate(key: String, text: String, context: Vec<String>, terms: Vec<String>, target: Option<String>) -> Result<String, String> {
    deepseek::translate(&key, &text, &context, &terms, target.as_deref().unwrap_or("zh")).await
}

/// iPhone 原生录音：现在是不是真的在录（来电等打断会让系统停掉录音）
#[tauri::command]
fn native_rec_alive() -> bool {
    native_rec::alive()
}

/// iPhone 原生录音：打断结束后接着录，返回是否接上了
#[tauri::command]
fn native_rec_recover() -> Result<bool, String> {
    native_rec::recover()
}

/// 听课时不自动锁屏（只在 iPhone 上有效）。同步命令，在主线程上跑。
#[tauri::command]
fn keep_awake(on: bool) {
    screen::keep_awake(on)
}

/// 按键震动，只在 iPhone 上有效。不写 async：同步命令在主线程上跑，系统要求震动在主线程触发。
#[tauri::command]
fn haptic(kind: String) {
    haptics::play(&kind)
}

/// 课上边听边记：根据最近的听写更新要点。返回整理好的 JSON。
#[tauri::command]
async fn live_notes(key: String, course: String, transcript: String, previous: String) -> Result<serde_json::Value, String> {
    deepseek::live_notes(&key, &course, &transcript, &previous).await
}

/// 下课后用整节的听写重新整理笔记。返回整理好的 JSON。
#[tauri::command]
async fn final_notes(key: String, course: String, transcript: String, terms: Vec<String>) -> Result<serde_json::Value, String> {
    deepseek::final_notes(&key, &course, &transcript, &terms).await
}

/// 设置页的“试一下”：分别检查两个密钥能不能用。
#[tauri::command]
async fn check_key(service: String, key: String) -> Result<(), String> {
    match service.as_str() {
        "groq" => groq::check(&key).await,
        "deepseek" => deepseek::check(&key).await,
        _ => Err("不认识的服务".into()),
    }
}

/// iPhone 原生录音：开始
#[tauri::command]
fn native_rec_start(keep_full: bool) -> Result<(), String> {
    native_rec::start(keep_full)
}

/// iPhone 原生录音：收走当前这段（原样返回 m4a 字节），next 为 true 时接着录下一段
#[tauri::command]
fn native_rec_cut(next: bool) -> Result<tauri::ipc::Response, String> {
    native_rec::cut(next).map(tauri::ipc::Response::new)
}

/// iPhone 原生录音：当前音量 0~1，用来画波形
#[tauri::command]
fn native_rec_level() -> f32 {
    native_rec::level()
}

#[tauri::command]
fn native_rec_pause() {
    native_rec::pause()
}

#[tauri::command]
fn native_rec_resume() -> Result<(), String> {
    native_rec::resume()
}

/// iPhone 原生录音：停下，返回整节录音（没存就是空的）
#[tauri::command]
fn native_rec_stop() -> Result<tauri::ipc::Response, String> {
    native_rec::stop().map(tauri::ipc::Response::new)
}

/// 把 encodeURIComponent 编过的字符串还原。
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            transcribe,
            translate,
            live_notes,
            final_notes,
            check_key,
            native_rec_start,
            native_rec_cut,
            native_rec_level,
            native_rec_pause,
            native_rec_resume,
            native_rec_stop,
            native_rec_alive,
            native_rec_recover,
            keep_awake,
            haptic
        ])
        .run(tauri::generate_context!())
        .expect("ingtrans 启动失败");
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn decodes_chinese_and_plain() {
        assert_eq!(percent_decode("%E5%B7%A5%E4%BD%9C%E7%94%B5%E6%9E%81"), "工作电极");
        assert_eq!(percent_decode("en"), "en");
        assert_eq!(percent_decode("a%20b"), "a b");
        assert_eq!(percent_decode("100%"), "100%");
    }
}
