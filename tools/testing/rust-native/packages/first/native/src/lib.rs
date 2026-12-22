#[cfg(any(feature = "unwanted", not(feature = "selected")))]
compile_error!("incorrect features");

#[napi_derive::napi]
pub fn build_dir() -> String {
    env!("BUILD_DIR").into()
}

#[napi_derive::napi]
pub fn value() -> u32 {
    engine::value()
}

#[test]
fn check_binding() {
    assert_eq!(value(), 40);
}
