//! 翻译和整理笔记：都交给 DeepSeek。

use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

const URL: &str = "https://api.deepseek.com/chat/completions";
const MODEL: &str = "deepseek-chat";

#[derive(Deserialize)]
struct Choice {
    message: Message,
}
#[derive(Deserialize)]
struct Message {
    content: String,
}
#[derive(Deserialize)]
struct Response {
    choices: Vec<Choice>,
}

async fn chat(key: &str, system: &str, user: &str, want_json: bool, timeout: u64) -> Result<String, String> {
    if key.trim().is_empty() {
        return Err("还没填 DeepSeek 密钥，请先到设置里填上".into());
    }
    let mut body = json!({
        "model": MODEL,
        "temperature": 0.3,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user }
        ]
    });
    if want_json {
        body["response_format"] = json!({ "type": "json_object" });
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout))
        .build()
        .map_err(|_| "网络组件启动失败".to_string())?;
    let resp = client
        .post(URL)
        .bearer_auth(key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "DeepSeek 太久没回应，请稍后再试".to_string()
            } else {
                "连不上 DeepSeek，请检查网络".to_string()
            }
        })?;
    let status = resp.status().as_u16();
    if status != 200 {
        return Err(match status {
            401 | 403 => "DeepSeek 密钥不对，请到设置里重新填".into(),
            402 => "DeepSeek 账户余额不足，请先充值".into(),
            429 => "DeepSeek 请求太频繁，等一会儿再试".into(),
            _ => format!("DeepSeek 出错了（{status}），请稍后再试"),
        });
    }
    let r: Response = resp.json().await.map_err(|_| "DeepSeek 返回的内容看不懂".to_string())?;
    r.choices
        .into_iter()
        .next()
        .map(|c| c.message.content.trim().to_string())
        .ok_or_else(|| "DeepSeek 没有返回内容".to_string())
}

fn parse_json(s: &str) -> Result<Value, String> {
    serde_json::from_str(s).map_err(|_| "整理出来的格式不对，请再试一次".to_string())
}

pub async fn translate(key: &str, text: &str, context: &[String], terms: &[String], target: &str) -> Result<String, String> {
    let system = if target == "en" {
        "你是课堂同声传译。把老师刚说的中文翻成自然、简洁的英文。\
        只输出译文，不要解释，不要加引号。专业术语用英文教材里的通行说法；\
        给了术语表时优先照术语表译。原文里标着 [没听清] 的地方，译文写 [unclear]。"
    } else {
        "你是课堂同声传译。把老师刚说的话翻成自然、口语化的简体中文；\
        原文本来就是中文的，就翻成英文。\
        只输出译文，不要解释，不要加引号。专业术语用中国大学课本里的通行译法；\
        给了术语表时优先照术语表译。原文里标着 [没听清] 的地方，译文也写 [没听清]。"
    };
    let mut user = String::new();
    if !terms.is_empty() {
        user.push_str("术语表：");
        user.push_str(&terms.join("；"));
        user.push_str("\n\n");
    }
    if !context.is_empty() {
        user.push_str("前面几句（只作参考，不用翻）：\n");
        user.push_str(&context.join("\n"));
        user.push_str("\n\n");
    }
    user.push_str("要翻的：\n");
    user.push_str(text);
    chat(key, system, &user, false, 30).await
}

const NOTES_SHAPE: &str = r#"只输出一个 JSON 对象，结构如下：
{
  "summary": "两三句话说这节讲了什么",
  "sections": [ { "title": "小标题", "points": ["要点", "要点"] } ],
  "terms": [ { "zh": "中文术语", "en": "英文原词" } ],
  "review": [ { "text": "回去要复习的地方", "time": "mm:ss" } ]
}
要点用中文，短句，一条一件事。不确定的内容在后面写（待确认）。
review 只放：听写里标了 [没听清] 的关键处、老师说考试会考或要回去看的地方。time 用听写里那一句的时间。"#;

pub async fn live_notes(key: &str, course: &str, transcript: &str, previous: &str) -> Result<Value, String> {
    let system = format!(
        "你在帮学生课上记笔记。课程：{course}。根据目前为止的听写，更新笔记。\
        已有笔记里的内容要保留，在后面补充新的；summary 可以先空着。\n{NOTES_SHAPE}"
    );
    let user = format!("已有笔记：\n{previous}\n\n最近的听写（带时间）：\n{transcript}");
    let out = chat(key, &system, &user, true, 60).await?;
    parse_json(&out)
}

pub async fn final_notes(key: &str, course: &str, transcript: &str, terms: &[String]) -> Result<Value, String> {
    let system = format!(
        "这是一整节课的听写，请整理成复习用的笔记。课程：{course}。\
        按老师讲的顺序分小节，合并重复的话，去掉口头禅和闲聊。\n{NOTES_SHAPE}"
    );
    let mut user = String::new();
    if !terms.is_empty() {
        user.push_str("课件术语表：");
        user.push_str(&terms.join("；"));
        user.push_str("\n\n");
    }
    user.push_str("整节听写（带时间）：\n");
    user.push_str(transcript);
    let out = chat(key, &system, &user, true, 180).await?;
    parse_json(&out)
}

/// 查余额的接口不花钱，正好用来试密钥
pub async fn check(key: &str) -> Result<(), String> {
    if key.trim().is_empty() {
        return Err("还没填 DeepSeek 密钥".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "网络组件启动失败".to_string())?;
    let resp = client
        .get("https://api.deepseek.com/user/balance")
        .bearer_auth(key.trim())
        .send()
        .await
        .map_err(|_| "连不上 DeepSeek，请检查网络".to_string())?;
    match resp.status().as_u16() {
        200 => Ok(()),
        401 | 403 => Err("DeepSeek 密钥不对".into()),
        s => Err(format!("DeepSeek 出错了（{s}）")),
    }
}
