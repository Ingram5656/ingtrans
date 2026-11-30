//! iPhone 的按键震动：用系统的 UIFeedbackGenerator（Taptic Engine）。
//!
//! kind:
//! - "tap"：轻点，按钮、切换标签
//! - "select"：选择变化，分段控件、开关、勾选
//! - "heavy"：重一点，开始和结束听课
//! - "success" / "warning"：完成、删除前确认
//!
//! 生成器在主线程里建一次就一直留着用；同步命令本来就在主线程上跑。

#[cfg(target_os = "ios")]
mod imp {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    use std::cell::Cell;
    use std::ffi::CStr;

    #[link(name = "UIKit", kind = "framework")]
    extern "C" {}

    thread_local! {
        static LIGHT: Cell<*mut AnyObject> = const { Cell::new(std::ptr::null_mut()) };
        static HEAVY: Cell<*mut AnyObject> = const { Cell::new(std::ptr::null_mut()) };
        static SELECT: Cell<*mut AnyObject> = const { Cell::new(std::ptr::null_mut()) };
        static NOTIFY: Cell<*mut AnyObject> = const { Cell::new(std::ptr::null_mut()) };
    }

    unsafe fn make(class: &CStr, style: Option<isize>) -> *mut AnyObject {
        let Some(cls) = AnyClass::get(class) else { return std::ptr::null_mut() };
        let obj: *mut AnyObject = msg_send![cls, alloc];
        if obj.is_null() {
            return obj;
        }
        let obj: *mut AnyObject = match style {
            Some(s) => msg_send![obj, initWithStyle: s],
            None => msg_send![obj, init],
        };
        if !obj.is_null() {
            let _: () = msg_send![obj, prepare];
        }
        obj
    }

    fn get(slot: &'static std::thread::LocalKey<Cell<*mut AnyObject>>, class: &CStr, style: Option<isize>) -> *mut AnyObject {
        slot.with(|c| {
            if c.get().is_null() {
                c.set(unsafe { make(class, style) });
            }
            c.get()
        })
    }

    pub fn play(kind: &str) {
        unsafe {
            match kind {
                "select" => {
                    let g = get(&SELECT, c"UISelectionFeedbackGenerator", None);
                    if !g.is_null() {
                        let _: () = msg_send![g, selectionChanged];
                        let _: () = msg_send![g, prepare];
                    }
                }
                "success" | "warning" => {
                    let g = get(&NOTIFY, c"UINotificationFeedbackGenerator", None);
                    if !g.is_null() {
                        // UINotificationFeedbackTypeSuccess = 0, Warning = 1
                        let t: isize = if kind == "success" { 0 } else { 1 };
                        let _: () = msg_send![g, notificationOccurred: t];
                        let _: () = msg_send![g, prepare];
                    }
                }
                "heavy" => {
                    // UIImpactFeedbackStyleMedium = 1
                    let g = get(&HEAVY, c"UIImpactFeedbackGenerator", Some(1));
                    if !g.is_null() {
                        let _: () = msg_send![g, impactOccurred];
                        let _: () = msg_send![g, prepare];
                    }
                }
                _ => {
                    // UIImpactFeedbackStyleLight = 0
                    let g = get(&LIGHT, c"UIImpactFeedbackGenerator", Some(0));
                    if !g.is_null() {
                        let _: () = msg_send![g, impactOccurred];
                        let _: () = msg_send![g, prepare];
                    }
                }
            }
        }
    }
}

#[cfg(not(target_os = "ios"))]
mod imp {
    pub fn play(_kind: &str) {}
}

pub use imp::play;
