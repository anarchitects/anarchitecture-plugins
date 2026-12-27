use wasm_bindgen::prelude::*;

#[cfg(any(not(feature = "browser"), feature = "unwanted"))]
compile_error!("Expected only the browser feature");

#[wasm_bindgen]
pub fn answer(input: u32) -> u32 {
    engine::answer(input)
}

#[test]
fn runs_on_host() {
    assert_eq!(env!("EXAMPLE_CARGO_CONFIG"), "nested");
    assert_eq!(answer(41), 42);
}
