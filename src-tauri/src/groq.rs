//! 听写：把一段声音发给 Groq 上的 Whisper，拿回带时间的句子。
//! 没把握的句子标成“没听清”，判断的三条线和 ingwork 一样。

use serde::{Deserialize, Serialize};
use std::time::Duration;

const URL: &str = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODEL: &str = "whisper-large-v3";
/// Groq 一次最多收 25 MB
const MAX_BYTES: usize = 25 * 1024 * 1024;

pub struct Options {
    pub key: String,
    /// 讲课的语言，比如 "en"；空着就让 Whisper 自己判断
    pub language: String,
    /// 术语提示，帮 Whisper 认出专业词
    pub prompt: String,
    /// 文件名，Groq 靠扩展名判断格式
    pub filename: String,
}

#[derive(Serialize)]
pub struct Segment {
    /// 相对这段声音开头的秒数
    pub start: f64,
    pub end: f64,
    pub text: String,
    /// 没把握，界面上标成“没听清”
    pub unclear: bool,
}

#[derive(Serialize)]
pub struct Transcript {
    pub segments: Vec<Segment>,
    /// 这段声音有多长（秒），用来估算花费
    pub duration: f64,
}

#[derive(Deserialize)]
struct RawSegment {
    start: f64,
    end: f64,
    text: String,
    #[serde(default)]
    avg_logprob: f64,
    #[serde(default)]
    compression_ratio: f64,
    #[serde(default)]
    no_speech_prob: f64,
}

#[derive(Deserialize)]
struct RawResponse {
    #[serde(default)]
    duration: f64,
    #[serde(default)]
    segments: Vec<RawSegment>,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "网络组件启动失败".to_string())
}

pub async fn transcribe(audio: Vec<u8>, opts: Options) -> Result<Transcript, String> {
    if opts.key.trim().is_empty() {
        return Err("还没填 Groq 密钥，请先到设置里填上".into());
    }
    if audio.len() > MAX_BYTES {
        return Err("文件太大了，请选 25 MB 以内的".into());
    }
    let filename = if opts.filename.is_empty() { "audio.wav".to_string() } else { opts.filename };
    let part = reqwest::multipart::Part::bytes(audio).file_name(filename);
    let mut form = reqwest::multipart::Form::new()
        .part("file", part)
        .text("model", MODEL)
        .text("response_format", "verbose_json")
        .text("temperature", "0");
    if !opts.language.is_empty() {
        form = form.text("language", opts.language);
    }
    if !opts.prompt.is_empty() {
        form = form.text("prompt", opts.prompt);
    }

    let resp = client()?
        .post(URL)
        .bearer_auth(opts.key.trim())
        .multipart(form)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Groq 太久没回应，请检查网络后再试".to_string()
            } else {
                "连不上 Groq，请检查网络".to_string()
            }
        })?;

    let status = resp.status().as_u16();
    if status != 200 {
        return Err(match status {
            401 | 403 => "Groq 密钥不对，请到设置里重新填".into(),
            413 => "文件太大了，请选 25 MB 以内的".into(),
            429 => "Groq 的免费额度暂时用完了，等一分钟再试".into(),
            400 => "Groq 认不出这段声音的格式".into(),
            _ => format!("Groq 出错了（{status}），请稍后再试"),
        });
    }

    let raw: RawResponse = resp.json().await.map_err(|_| "Groq 返回的内容看不懂".to_string())?;
    let segments = raw
        .segments
        .into_iter()
        .filter(|s| !s.text.trim().is_empty())
        // 大概率不是人说话，直接丢掉；安静时 Whisper 常会编出“you”“Thank you.”之类的字幕
        .filter(|s| s.no_speech_prob <= 0.6 && !is_hallucination(&s.text, s.no_speech_prob))
        .map(|s| Segment {
            unclear: s.avg_logprob < -1.0 || s.compression_ratio > 2.4 || s.no_speech_prob > 0.6,
            start: s.start,
            end: s.end,
            text: s.text.trim().to_string(),
        })
        .collect();
    Ok(Transcript { segments, duration: raw.duration })
}

/// 安静或只有杂音时 Whisper 常编的几句话。只在这句很短、又有一定可能不是人声时才当作编的
fn is_hallucination(text: &str, no_speech_prob: f64) -> bool {
    const COMMON: [&str; 8] = [
        "you",
        "thank you",
        "thanks for watching",
        "thank you for watching",
        "bye",
        "okay",
        "so",
        "subtitles by the amara.org community",
    ];
    let t: String = text
        .trim()
        .trim_matches(|c: char| c.is_ascii_punctuation() || c.is_whitespace())
        .to_lowercase();
    no_speech_prob > 0.2 && COMMON.contains(&t.as_str())
}

/// 用列模型的接口试一下密钥，不花钱
pub async fn check(key: &str) -> Result<(), String> {
    if key.trim().is_empty() {
        return Err("还没填 Groq 密钥".into());
    }
    let resp = client()?
        .get("https://api.groq.com/openai/v1/models")
        .bearer_auth(key.trim())
        .send()
        .await
        .map_err(|_| "连不上 Groq，请检查网络".to_string())?;
    match resp.status().as_u16() {
        200 => Ok(()),
        401 | 403 => Err("Groq 密钥不对".into()),
        s => Err(format!("Groq 出错了（{s}）")),
    }
}
