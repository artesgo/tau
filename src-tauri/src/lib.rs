mod ingredients;
mod recipes;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            recipes::get_recipes,
            recipes::add_recipe,
            recipes::update_recipe,
            recipes::delete_recipe,
            ingredients::get_ingredients,
            ingredients::add_category,
            ingredients::add_ingredient,
            ingredients::move_ingredient,
            ingredients::rename_ingredient,
            ingredients::delete_ingredient
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
