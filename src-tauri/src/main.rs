// 电脑上调试时的入口；手机上直接从 lib.rs 的 run() 启动
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    ingtrans_lib::run()
}
