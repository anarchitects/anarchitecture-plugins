fn main() {
    napi_build::setup();
    println!(
        "cargo:rustc-env=BUILD_DIR={}",
        std::env::var("OUT_DIR").unwrap()
    );
}
