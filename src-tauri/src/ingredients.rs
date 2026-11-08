use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Clone)]
pub struct Category {
    pub id: u64,
    pub name: String,
    pub items: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Fridge {
    categories: Vec<Category>,
}

// seed data lives next to the source; it only seeds the first run
const SEED: &str = include_str!("../ingredients.json");

impl Fridge {
    fn seed() -> Result<Self, String> {
        serde_json::from_str(SEED).map_err(|e| e.to_string())
    }

    fn add_category(&mut self, name: String) -> Result<Category, String> {
        let name = name.trim().to_string();
        if name.is_empty() {
            return Err("category name is required".into());
        }
        if self.categories.iter().any(|c| c.name.eq_ignore_ascii_case(&name)) {
            return Err("category already exists".into());
        }
        let id = self.categories.iter().map(|c| c.id).max().unwrap_or(0) + 1;
        let category = Category { id, name, items: Vec::new() };
        self.categories.push(category.clone());
        Ok(category)
    }

    fn category(&mut self, id: u64) -> Result<&mut Category, String> {
        self.categories
            .iter_mut()
            .find(|c| c.id == id)
            .ok_or_else(|| "category not found".into())
    }

    fn add_ingredient(&mut self, id: u64, name: String) -> Result<(), String> {
        let name = name.trim().to_string();
        if name.is_empty() {
            return Err("ingredient name is required".into());
        }
        // names are globally unique so stock ticks can't diverge per category
        if self
            .categories
            .iter()
            .any(|c| c.items.iter().any(|item| item.eq_ignore_ascii_case(&name)))
        {
            return Err("ingredient already exists".into());
        }
        let category = self.category(id)?;
        category.items.push(name);
        Ok(())
    }

    fn rename_ingredient(&mut self, id: u64, from: &str, to: String) -> Result<(), String> {
        let to = to.trim().to_string();
        if to.is_empty() {
            return Err("ingredient name is required".into());
        }
        if self
            .categories
            .iter()
            .any(|c| c.items.iter().any(|item| item != from && item.eq_ignore_ascii_case(&to)))
        {
            return Err("ingredient already exists".into());
        }
        let category = self.category(id)?;
        let item = category
            .items
            .iter_mut()
            .find(|item| item.as_str() == from)
            .ok_or("ingredient not found")?;
        *item = to;
        Ok(())
    }

    fn move_ingredient(&mut self, id: u64, name: &str) -> Result<(), String> {
        let mut source_id = None;
        let mut canonical = String::new();
        for category in &self.categories {
            if let Some(item) = category
                .items
                .iter()
                .find(|item| item.eq_ignore_ascii_case(name))
            {
                source_id = Some(category.id);
                canonical = item.clone();
                break;
            }
        }
        let source_id = source_id.ok_or("ingredient not found")?;
        if source_id == id {
            return Err("ingredient is already in this category".into());
        }
        let target = self
            .categories
            .iter_mut()
            .find(|c| c.id == id)
            .ok_or_else(|| "category not found".to_string())?;
        target.items.push(canonical.clone());
        if let Some(source) = self.categories.iter_mut().find(|c| c.id == source_id) {
            source.items.retain(|item| !item.eq_ignore_ascii_case(&canonical));
        }
        Ok(())
    }

    fn delete_ingredient(&mut self, id: u64, name: &str) {
        if let Some(category) = self.categories.iter_mut().find(|c| c.id == id) {
            category.items.retain(|item| item != name);
        }
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("ingredients.json"))
}

fn load(app: &AppHandle) -> Result<Fridge, String> {
    let path = path(app)?;
    if !path.exists() {
        return Fridge::seed();
    }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn save(app: &AppHandle, fridge: &Fridge) -> Result<(), String> {
    let path = path(app)?;
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string_pretty(fridge).map_err(|e| e.to_string())?;
    fs::write(&tmp, raw).map_err(|e| e.to_string())?;
    // write-then-rename so a crash mid-write can't truncate the real file
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_ingredients(app: AppHandle) -> Result<Vec<Category>, String> {
    Ok(load(&app)?.categories)
}

#[tauri::command]
pub fn add_category(app: AppHandle, name: String) -> Result<Category, String> {
    let mut fridge = load(&app)?;
    let category = fridge.add_category(name)?;
    save(&app, &fridge)?;
    Ok(category)
}

#[tauri::command]
pub fn add_ingredient(app: AppHandle, category_id: u64, name: String) -> Result<(), String> {
    let mut fridge = load(&app)?;
    fridge.add_ingredient(category_id, name)?;
    save(&app, &fridge)
}

#[tauri::command]
pub fn rename_ingredient(
    app: AppHandle,
    category_id: u64,
    from: String,
    to: String,
) -> Result<(), String> {
    let mut fridge = load(&app)?;
    fridge.rename_ingredient(category_id, &from, to)?;
    save(&app, &fridge)
}

#[tauri::command]
pub fn move_ingredient(app: AppHandle, category_id: u64, name: String) -> Result<(), String> {
    let mut fridge = load(&app)?;
    fridge.move_ingredient(category_id, &name)?;
    save(&app, &fridge)
}

#[tauri::command]
pub fn delete_ingredient(app: AppHandle, category_id: u64, name: String) -> Result<(), String> {
    let mut fridge = load(&app)?;
    fridge.delete_ingredient(category_id, &name);
    save(&app, &fridge)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fridge() -> Fridge {
        Fridge {
            categories: vec![Category {
                id: 1,
                name: "Protein".into(),
                items: vec!["Egg".into(), "Tofu".into()],
            }],
        }
    }

    #[test]
    fn seed_parses_and_has_categories() {
        let fridge = Fridge::seed().unwrap();
        assert_eq!(fridge.categories.len(), 7);
        assert!(fridge.categories[0].items.iter().any(|i| i == "Egg"));
    }

    #[test]
    fn seed_has_no_duplicate_ingredient_names() {
        let fridge = Fridge::seed().unwrap();
        let mut seen = std::collections::HashSet::new();
        for item in fridge.categories.iter().flat_map(|c| &c.items) {
            assert!(seen.insert(item.to_lowercase()), "duplicate ingredient: {item}");
        }
    }

    #[test]
    fn add_category_assigns_next_id_and_starts_empty() {
        let mut fridge = fridge();
        let category = fridge.add_category("Fruit".into()).unwrap();
        assert_eq!(category.id, 2);
        assert!(category.items.is_empty());
        assert_eq!(fridge.categories.len(), 2);
    }

    #[test]
    fn add_category_rejects_duplicate_and_blank_names() {
        let mut fridge = fridge();
        assert!(fridge.add_category("protein".into()).is_err());
        assert!(fridge.add_category("  ".into()).is_err());
    }

    #[test]
    fn add_ingredient_appends_to_category() {
        let mut fridge = fridge();
        fridge.add_ingredient(1, " Bacon ".into()).unwrap();
        assert_eq!(fridge.categories[0].items, vec!["Egg", "Tofu", "Bacon"]);
    }

    #[test]
    fn add_ingredient_rejects_duplicates_across_categories() {
        let mut fridge = fridge();
        fridge.add_category("Veggie".into()).unwrap();
        assert!(fridge.add_ingredient(2, "egg".into()).is_err());
        assert!(fridge.add_ingredient(1, "egg".into()).is_err());
        assert!(fridge.add_ingredient(99, "Egg".into()).is_err());
    }

    #[test]
    fn rename_ingredient_only_touches_the_named_item() {
        let mut fridge = fridge();
        fridge.rename_ingredient(1, "Tofu", "Silken tofu".into()).unwrap();
        assert_eq!(fridge.categories[0].items, vec!["Egg", "Silken tofu"]);
    }

    #[test]
    fn rename_ingredient_rejects_collision_and_blank() {
        let mut fridge = fridge();
        assert!(fridge.rename_ingredient(1, "Tofu", "Egg".into()).is_err());
        assert!(fridge.rename_ingredient(1, "Tofu", " ".into()).is_err());
    }

    #[test]
    fn rename_ingredient_rejects_name_used_in_another_category() {
        let mut fridge = fridge();
        fridge.add_category("Veggie".into()).unwrap();
        fridge.add_ingredient(2, "Bacon".into()).unwrap();
        assert!(fridge.rename_ingredient(1, "Tofu", "Bacon".into()).is_err());
    }

    #[test]
    fn move_ingredient_moves_between_categories() {
        let mut fridge = fridge();
        fridge.add_category("Veggie".into()).unwrap();
        fridge.move_ingredient(2, "tofu").unwrap();
        assert_eq!(fridge.categories[0].items, vec!["Egg"]);
        assert_eq!(fridge.categories[1].items, vec!["Tofu"]);
    }

    #[test]
    fn move_ingredient_rejects_missing_or_same_category() {
        let mut fridge = fridge();
        assert!(fridge.move_ingredient(1, "Tofu").is_err());
        assert!(fridge.move_ingredient(99, "Tofu").is_err());
        assert!(fridge.move_ingredient(1, "Nope").is_err());
    }

    #[test]
    fn delete_ingredient_removes_only_that_item() {
        let mut fridge = fridge();
        fridge.delete_ingredient(1, "Egg");
        assert_eq!(fridge.categories[0].items, vec!["Tofu"]);
    }
}
