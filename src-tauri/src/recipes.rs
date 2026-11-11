use std::{fs, io::Write, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

#[derive(Serialize, Deserialize, Clone)]
pub struct Recipe {
    pub id: u64,
    pub title: String,
    pub ingredients: String,
    pub instructions: String,
    // data URL; default keeps older recipes.json files readable
    #[serde(default)]
    pub image: String,
}

#[derive(Serialize, Deserialize, Default)]
struct RecipeBook {
    recipes: Vec<Recipe>,
}

impl RecipeBook {
    fn add(
        &mut self,
        title: String,
        ingredients: String,
        instructions: String,
        image: String,
    ) -> Recipe {
        let id = self.recipes.iter().map(|r| r.id).max().unwrap_or(0) + 1;
        let recipe = Recipe { id, title, ingredients, instructions, image };
        self.recipes.push(recipe.clone());
        recipe
    }

    fn update(&mut self, recipe: Recipe) -> Result<(), String> {
        let slot = self
            .recipes
            .iter_mut()
            .find(|r| r.id == recipe.id)
            .ok_or("recipe not found")?;
        *slot = recipe;
        Ok(())
    }

    fn delete(&mut self, id: u64) {
        self.recipes.retain(|r| r.id != id);
    }

    fn subset(&self, ids: &[u64]) -> Vec<Recipe> {
        self.recipes
            .iter()
            .filter(|recipe| ids.is_empty() || ids.contains(&recipe.id))
            .cloned()
            .collect()
    }

    // imported recipes keep their content but get fresh ids so they can't
    // collide with whatever already exists in this install
    fn import(&mut self, recipes: Vec<Recipe>) -> usize {
        let count = recipes.len();
        for recipe in recipes {
            self.add(recipe.title, recipe.ingredients, recipe.instructions, recipe.image);
        }
        count
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("recipes.json"))
}

fn load(app: &AppHandle) -> Result<RecipeBook, String> {
    let path = path(app)?;
    if !path.exists() {
        return Ok(RecipeBook::default());
    }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn save(app: &AppHandle, book: &RecipeBook) -> Result<(), String> {
    let path = path(app)?;
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string_pretty(book).map_err(|e| e.to_string())?;
    fs::write(&tmp, raw).map_err(|e| e.to_string())?;
    // write-then-rename so a crash mid-write can't truncate the real file
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_recipes(app: AppHandle) -> Result<Vec<Recipe>, String> {
    Ok(load(&app)?.recipes)
}

#[tauri::command]
pub fn add_recipe(
    app: AppHandle,
    title: String,
    ingredients: String,
    instructions: String,
    image: String,
) -> Result<Recipe, String> {
    let mut book = load(&app)?;
    let recipe = book.add(title, ingredients, instructions, image);
    save(&app, &book)?;
    Ok(recipe)
}

#[tauri::command]
pub fn update_recipe(app: AppHandle, recipe: Recipe) -> Result<(), String> {
    let mut book = load(&app)?;
    book.update(recipe)?;
    save(&app, &book)
}

#[tauri::command]
pub fn delete_recipe(app: AppHandle, id: u64) -> Result<(), String> {
    let mut book = load(&app)?;
    book.delete(id);
    save(&app, &book)
}

#[tauri::command]
pub fn export_recipes(app: AppHandle, path: String, ids: Vec<u64>) -> Result<(), String> {
    let book = load(&app)?;
    let out = RecipeBook { recipes: book.subset(&ids) };
    let raw = serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?;
    // dialog returns content:// URIs on Android; std::fs can't open those
    let mut opts = OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    let mut file = app
        .fs()
        .open(path.parse::<FilePath>().unwrap(), opts)
        .map_err(|e| e.to_string())?;
    file.write_all(raw.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_recipes_json(app: AppHandle, ids: Vec<u64>) -> Result<String, String> {
    let book = load(&app)?;
    let out = RecipeBook { recipes: book.subset(&ids) };
    serde_json::to_string_pretty(&out).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_recipes(app: AppHandle, path: String) -> Result<usize, String> {
    let raw = app
        .fs()
        .read_to_string(path.parse::<FilePath>().unwrap())
        .map_err(|e| e.to_string())?;
    let incoming: RecipeBook = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let mut book = load(&app)?;
    let count = book.import(incoming.recipes);
    save(&app, &book)?;
    Ok(count)
}

#[tauri::command]
pub fn import_recipes_json(app: AppHandle, raw: String) -> Result<usize, String> {
    let incoming: RecipeBook = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let mut book = load(&app)?;
    let count = book.import(incoming.recipes);
    save(&app, &book)?;
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book() -> RecipeBook {
        let mut book = RecipeBook::default();
        book.add("Soup".into(), "water".into(), "boil".into(), String::new());
        book.add("Toast".into(), "bread".into(), "toast".into(), String::new());
        book
    }

    #[test]
    fn add_assigns_incrementing_ids() {
        let book = book();
        assert_eq!(book.recipes[0].id, 1);
        assert_eq!(book.recipes[1].id, 2);
    }

    #[test]
    fn update_replaces_only_the_matching_recipe() {
        let mut book = book();
        let mut edited = book.recipes[0].clone();
        edited.title = "Stew".into();
        book.update(edited).unwrap();
        assert_eq!(book.recipes[0].title, "Stew");
        assert_eq!(book.recipes[1].title, "Toast");
    }

    #[test]
    fn delete_removes_only_the_matching_id() {
        let mut book = book();
        book.delete(1);
        assert_eq!(book.recipes.len(), 1);
        assert_eq!(book.recipes[0].id, 2);
    }

    #[test]
    fn old_recipes_without_image_still_load() {
        let book: RecipeBook = serde_json::from_str(
            r#"{"recipes":[{"id":1,"title":"t","ingredients":"i","instructions":"x"}]}"#,
        )
        .unwrap();
        assert_eq!(book.recipes[0].image, "");
    }

    #[test]
    fn subset_returns_all_when_ids_is_empty() {
        let book = book();
        assert_eq!(book.subset(&[]).len(), 2);
    }

    #[test]
    fn subset_returns_only_requested_recipes() {
        let book = book();
        let picked = book.subset(&[2]);
        assert_eq!(picked.len(), 1);
        assert_eq!(picked[0].title, "Toast");
    }

    #[test]
    fn import_appends_with_fresh_ids() {
        let mut book = book();
        let incoming = vec![Recipe {
            id: 1,
            title: "Pie".into(),
            ingredients: "apple".into(),
            instructions: "bake".into(),
            image: "data:image/png;base64,x".into(),
        }];
        assert_eq!(book.import(incoming), 1);
        let imported = &book.recipes[2];
        assert_eq!(imported.id, 3);
        assert_eq!(imported.title, "Pie");
        assert_eq!(imported.image, "data:image/png;base64,x");
    }
}
