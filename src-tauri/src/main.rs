#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // nom du crate lib = nom du package "voxora-ai" -> voxora_ai (pas voxora_ai_lib)
    voxora_ai::run();
}
