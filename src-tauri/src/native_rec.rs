//! iPhone 上的原生录音：用系统的 AVAudioRecorder 录成一段段 m4a。
//!
//! 为什么不用网页内核录音：在 iPhone 上网页内核拿到的麦克风声音常常是静音。
//! 系统录音器能稳定录到声音，配合后台音频模式，锁屏后也能继续录。
//!
//! 前端每 10 秒调一次 `native_rec_cut`：结束当前这段、马上开始下一段，并把录好的这段原样返回。
//! 需要保存整节录音时，另有一个录音器从头录到尾。
//!
//! 这里用 objc2 的动态消息调用系统类，所有对象指针都只在这个文件里用。

#[cfg(target_os = "ios")]
mod imp {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    use std::ffi::{CStr, CString};
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    // 让链接器带上 AVFAudio（AVAudioSession、AVAudioRecorder 在这里）
    #[link(name = "AVFAudio", kind = "framework")]
    extern "C" {}

    /// kAudioFormatMPEG4AAC = 'aac '
    const FORMAT_AAC: i32 = 0x6161_6320;
    /// AVAudioQualityHigh
    const QUALITY_HIGH: i32 = 0x60;
    /// AVAudioSessionCategoryOptions: DefaultToSpeaker | AllowBluetooth
    const SESSION_OPTIONS: usize = 0x8 | 0x4;
    /// AVAudioSessionRecordPermission
    const PERMISSION_UNDETERMINED: usize = 0x756e_6474; // 'undt'
    const PERMISSION_DENIED: usize = 0x6465_6e79; // 'deny'

    struct Rec {
        seg: *mut AnyObject,
        seg_path: PathBuf,
        full: *mut AnyObject,
        full_path: Option<PathBuf>,
        n: u32,
    }
    // 只在主线程的同步命令里用到，加锁保护
    unsafe impl Send for Rec {}

    static STATE: Mutex<Option<Rec>> = Mutex::new(None);

    fn class(name: &CStr) -> Result<&'static AnyClass, String> {
        AnyClass::get(name).ok_or_else(|| "系统录音组件没有加载".to_string())
    }

    unsafe fn nsstring(s: &str) -> Result<*mut AnyObject, String> {
        let c = CString::new(s).map_err(|_| "路径里有不支持的字符".to_string())?;
        let cls = class(c"NSString")?;
        let obj: *mut AnyObject = msg_send![cls, stringWithUTF8String: c.as_ptr()];
        Ok(obj)
    }

    unsafe fn number_i32(v: i32) -> Result<*mut AnyObject, String> {
        let cls = class(c"NSNumber")?;
        let obj: *mut AnyObject = msg_send![cls, numberWithInt: v];
        Ok(obj)
    }

    unsafe fn number_f64(v: f64) -> Result<*mut AnyObject, String> {
        let cls = class(c"NSNumber")?;
        let obj: *mut AnyObject = msg_send![cls, numberWithDouble: v];
        Ok(obj)
    }

    unsafe fn session() -> Result<*mut AnyObject, String> {
        let cls = class(c"AVAudioSession")?;
        let s: *mut AnyObject = msg_send![cls, sharedInstance];
        if s.is_null() {
            return Err("系统录音组件没有加载".into());
        }
        Ok(s)
    }

    /// 建一个录音器并开始录。sample_rate 16000 足够听写；整节录音用 22050 听起来好一点
    unsafe fn new_recorder(path: &Path, sample_rate: f64) -> Result<*mut AnyObject, String> {
        let _ = std::fs::remove_file(path);
        let dict_cls = class(c"NSMutableDictionary")?;
        let settings: *mut AnyObject = msg_send![dict_cls, dictionary];
        let pairs: [(&str, *mut AnyObject); 4] = [
            ("AVFormatIDKey", number_i32(FORMAT_AAC)?),
            ("AVSampleRateKey", number_f64(sample_rate)?),
            ("AVNumberOfChannelsKey", number_i32(1)?),
            ("AVEncoderAudioQualityKey", number_i32(QUALITY_HIGH)?),
        ];
        for (k, v) in pairs {
            let key = nsstring(k)?;
            let _: () = msg_send![settings, setObject: v, forKey: key];
        }

        let url_cls = class(c"NSURL")?;
        let path_str = nsstring(&path.to_string_lossy())?;
        let url: *mut AnyObject = msg_send![url_cls, fileURLWithPath: path_str];

        let rec_cls = class(c"AVAudioRecorder")?;
        let rec: *mut AnyObject = msg_send![rec_cls, alloc];
        let no_error: *mut *mut AnyObject = std::ptr::null_mut();
        let rec: *mut AnyObject = msg_send![rec, initWithURL: url, settings: settings, error: no_error];
        if rec.is_null() {
            return Err("录音器建不起来".into());
        }
        let _: () = msg_send![rec, setMeteringEnabled: true];
        let _: bool = msg_send![rec, prepareToRecord];
        let ok: bool = msg_send![rec, record];
        if !ok {
            return Err("没能开始录音，请确认已允许 ingtrans 使用麦克风".into());
        }
        Ok(rec)
    }

    /// 停下一个录音器。录音器对象很小，这里不手动释放（每 10 秒一个，一节课几百个，可以忽略）
    unsafe fn finish(rec: *mut AnyObject) {
        if rec.is_null() {
            return;
        }
        let _: () = msg_send![rec, stop];
    }

    fn dir() -> PathBuf {
        let d = std::env::temp_dir().join("ingtrans-rec");
        let _ = std::fs::create_dir_all(&d);
        d
    }

    fn seg_path(n: u32) -> PathBuf {
        dir().join(format!("seg-{n}.m4a"))
    }

    pub fn start(keep_full: bool) -> Result<(), String> {
        let mut st = STATE.lock().map_err(|_| "录音状态出错了".to_string())?;
        if let Some(old) = st.take() {
            unsafe {
                finish(old.seg);
                finish(old.full);
            }
        }
        unsafe {
            let s = session()?;
            let perm: usize = msg_send![s, recordPermission];
            if perm == PERMISSION_DENIED {
                return Err("没有麦克风权限，请到手机的设置里允许 ingtrans 使用麦克风".into());
            }
            let category = nsstring("AVAudioSessionCategoryPlayAndRecord")?;
            let no_error: *mut *mut AnyObject = std::ptr::null_mut();
            let ok: bool = msg_send![s, setCategory: category, withOptions: SESSION_OPTIONS, error: no_error];
            if !ok {
                return Err("没能切换到录音模式，请退出重开 ingtrans".into());
            }
            let ok: bool = msg_send![s, setActive: true, error: no_error];
            if !ok {
                return Err("麦克风被别的应用占着，请先关掉正在录音或通话的应用".into());
            }

            if perm == PERMISSION_UNDETERMINED {
                // 第一次用：开一下录音器，系统会弹出询问；等用户允许后再点一次开始
                if let Ok(r) = new_recorder(&seg_path(0), 16000.0) {
                    finish(r);
                }
                return Err("请在弹出的窗口里允许使用麦克风，然后再点一次“开始听课”".into());
            }

            let seg = new_recorder(&seg_path(1), 16000.0)?;
            let (full, full_path) = if keep_full {
                let p = dir().join("full.m4a");
                match new_recorder(&p, 22050.0) {
                    Ok(r) => (r, Some(p)),
                    Err(_) => (std::ptr::null_mut(), None),
                }
            } else {
                (std::ptr::null_mut(), None)
            };
            *st = Some(Rec { seg, seg_path: seg_path(1), full, full_path, n: 1 });
        }
        Ok(())
    }

    /// 结束当前这段并返回它的内容；next 为 true 时马上开始下一段
    pub fn cut(next: bool) -> Result<Vec<u8>, String> {
        let mut st = STATE.lock().map_err(|_| "录音状态出错了".to_string())?;
        let rec = st.as_mut().ok_or_else(|| "还没有开始录音".to_string())?;
        let old_path = rec.seg_path.clone();
        let had = !rec.seg.is_null();
        unsafe {
            finish(rec.seg);
            rec.seg = std::ptr::null_mut();
        }
        // 先把录好的这段读出来，再开下一段：下一段开不起来（比如正在来电）也不丢这一段
        let bytes = if had { std::fs::read(&old_path).unwrap_or_default() } else { Vec::new() };
        let _ = std::fs::remove_file(&old_path);
        if next {
            rec.n += 1;
            rec.seg_path = seg_path(rec.n);
            // 开不起来就先空着，alive() 会报告，前端负责提示和 recover()
            rec.seg = unsafe { new_recorder(&rec.seg_path, 16000.0) }.unwrap_or(std::ptr::null_mut());
        }
        Ok(bytes)
    }

    /// 当前音量，0~1
    pub fn level() -> f32 {
        let Ok(st) = STATE.lock() else { return 0.0 };
        let Some(rec) = st.as_ref() else { return 0.0 };
        if rec.seg.is_null() {
            return 0.0;
        }
        unsafe {
            let _: () = msg_send![rec.seg, updateMeters];
            let db: f32 = msg_send![rec.seg, averagePowerForChannel: 0usize];
            ((db + 50.0) / 50.0).clamp(0.0, 1.0)
        }
    }

    /// 暂停：当前这段由前端先 cut(false) 收走；这里只暂停整节录音
    pub fn pause() {
        let Ok(st) = STATE.lock() else { return };
        if let Some(rec) = st.as_ref() {
            if !rec.full.is_null() {
                unsafe {
                    let _: () = msg_send![rec.full, pause];
                }
            }
        }
    }

    pub fn resume() -> Result<(), String> {
        let mut st = STATE.lock().map_err(|_| "录音状态出错了".to_string())?;
        let rec = st.as_mut().ok_or_else(|| "还没有开始录音".to_string())?;
        unsafe {
            if !rec.full.is_null() {
                let _: bool = msg_send![rec.full, record];
            }
            if rec.seg.is_null() {
                rec.n += 1;
                rec.seg_path = seg_path(rec.n);
                rec.seg = new_recorder(&rec.seg_path, 16000.0)?;
            }
        }
        Ok(())
    }

    /// 现在是不是真的在录：来电、Siri、闹钟会让系统把录音停掉
    pub fn alive() -> bool {
        let Ok(st) = STATE.lock() else { return false };
        let Some(rec) = st.as_ref() else { return false };
        if rec.seg.is_null() {
            return false;
        }
        unsafe {
            let on: bool = msg_send![rec.seg, isRecording];
            on
        }
    }

    /// 打断结束后接着录：重新占用麦克风，整节录音接着往后录，当前这段重新开。
    /// 返回是否已经接上（电话还没挂时会失败，前端过一会儿再试）
    pub fn recover() -> Result<bool, String> {
        let mut st = STATE.lock().map_err(|_| "录音状态出错了".to_string())?;
        let rec = st.as_mut().ok_or_else(|| "还没有开始录音".to_string())?;
        unsafe {
            let s = session()?;
            let no_error: *mut *mut AnyObject = std::ptr::null_mut();
            let ok: bool = msg_send![s, setActive: true, error: no_error];
            if !ok {
                return Ok(false);
            }
            if !rec.full.is_null() {
                let on: bool = msg_send![rec.full, isRecording];
                if !on {
                    let _: bool = msg_send![rec.full, record];
                }
            }
            let seg_on: bool = if rec.seg.is_null() { false } else { msg_send![rec.seg, isRecording] };
            if !seg_on {
                // 被打断的那一小段可能已经坏了，丢掉重开
                finish(rec.seg);
                rec.n += 1;
                rec.seg_path = seg_path(rec.n);
                rec.seg = new_recorder(&rec.seg_path, 16000.0).unwrap_or(std::ptr::null_mut());
            }
            Ok(!rec.seg.is_null())
        }
    }

    /// 停下全部录音，返回整节录音（没存就是空的）
    pub fn stop() -> Result<Vec<u8>, String> {
        let mut st = STATE.lock().map_err(|_| "录音状态出错了".to_string())?;
        let Some(rec) = st.take() else { return Ok(Vec::new()) };
        unsafe {
            finish(rec.seg);
            finish(rec.full);
            if let Ok(s) = session() {
                let no_error: *mut *mut AnyObject = std::ptr::null_mut();
                // 1 = NotifyOthersOnDeactivation：让被打断的音乐接着放
                let _: bool = msg_send![s, setActive: false, withOptions: 1usize, error: no_error];
            }
        }
        let _ = std::fs::remove_file(&rec.seg_path);
        let bytes = match &rec.full_path {
            Some(p) => {
                let b = std::fs::read(p).unwrap_or_default();
                let _ = std::fs::remove_file(p);
                b
            }
            None => Vec::new(),
        };
        Ok(bytes)
    }
}

#[cfg(not(target_os = "ios"))]
mod imp {
    const NOT_HERE: &str = "原生录音只在 iPhone 上可用";
    pub fn start(_keep_full: bool) -> Result<(), String> {
        Err(NOT_HERE.into())
    }
    pub fn cut(_next: bool) -> Result<Vec<u8>, String> {
        Err(NOT_HERE.into())
    }
    pub fn level() -> f32 {
        0.0
    }
    pub fn pause() {}
    pub fn resume() -> Result<(), String> {
        Err(NOT_HERE.into())
    }
    pub fn alive() -> bool {
        false
    }
    pub fn recover() -> Result<bool, String> {
        Err(NOT_HERE.into())
    }
    pub fn stop() -> Result<Vec<u8>, String> {
        Ok(Vec::new())
    }
}

pub use imp::*;
