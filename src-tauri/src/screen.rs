//! 听课时让 iPhone 不自动锁屏：设置 UIApplication 的 idleTimerDisabled。
//! 安卓那边用网页的 Screen Wake Lock，不走这里。

#[cfg(target_os = "ios")]
mod imp {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};

    #[link(name = "UIKit", kind = "framework")]
    extern "C" {}

    /// 必须在主线程调用；同步命令本来就在主线程上跑
    pub fn keep_awake(on: bool) {
        let Some(cls) = AnyClass::get(c"UIApplication") else { return };
        unsafe {
            let app: *mut AnyObject = msg_send![cls, sharedApplication];
            if !app.is_null() {
                let _: () = msg_send![app, setIdleTimerDisabled: on];
            }
        }
    }
}

#[cfg(not(target_os = "ios"))]
mod imp {
    pub fn keep_awake(_on: bool) {}
}

pub use imp::keep_awake;
