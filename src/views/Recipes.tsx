import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import MDEditor from "@uiw/react-md-editor/nohighlight";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { DeleteIcon } from "../icons/DeleteIcon";
import { EditIcon } from "../icons/EditIcon";
import { ExportIcon } from "../icons/ExportIcon";
import "./recipes.css";
import { loadStock } from "./stock";

type Recipe = {
	id: number;
	title: string;
	ingredients: string;
	instructions: string;
	image: string;
};

const EMPTY = { title: "", ingredients: "", instructions: "", image: "" };
const MAX_IMAGE_PX = 1024;
const NEW_ID = -1;

type Draft = typeof EMPTY;

const TASK_LINE = /^\s*[-*]\s*\[[ xX]\]\s*/;

const JSON_FILTERS = [{ name: "Recipe JSON", extensions: ["json"] }];

// recipe titles can contain characters a file name cannot
function exportFileName(recipe: Recipe) {
	return `${recipe.title.replace(/[^\w\- ]+/g, "").trim() || "recipe"}.json`;
}

// only markdown task list lines ("- [ ] item") count as ingredients
function stockLines(ingredients: string, inStock: string[]) {
	return ingredients.split("\n").map((raw) => {
		const match = raw.match(TASK_LINE);
		const line = match ? raw.slice(match[0].length).trim().toLowerCase() : "";
		return {
			raw,
			matched: !!match,
			stocked:
				!!match &&
				inStock.some((name) => line.includes(name) || line.includes(name.replace(/s$/, ""))),
		};
	});
}

function stockStatus(ingredients: string, inStock: string[]) {
	const lines = stockLines(ingredients, inStock).filter(({ matched }) => matched);
	// shortcut: lines match on substrings with a trailing "s" ignored, so
	// "bananas" matches "banana" but irregular plurals and quantities do not;
	// parse ingredient names properly if that starts mattering.
	const missing = lines.filter(({ stocked }) => !stocked).length;
	// recipes with no ingredient lines sort last instead of looking ready
	return { missing: lines.length ? missing : Number.POSITIVE_INFINITY, total: lines.length };
}

// view modal ticks the task list boxes to match what is in stock
function annotateStock(ingredients: string, inStock: string[]) {
	return stockLines(ingredients, inStock)
		.map(({ raw, matched, stocked }) =>
			matched ? raw.replace(/\[[ xX]\]/, stocked ? "[x]" : "[ ]") : raw,
		)
		.join("\n");
}

// recipes.json holds the image inline, so downscale before base64-encoding it
function imageToDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(url);
			const scale = Math.min(1, MAX_IMAGE_PX / Math.max(img.width, img.height));
			const canvas = document.createElement("canvas");
			canvas.width = Math.round(img.width * scale);
			canvas.height = Math.round(img.height * scale);
			canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
			resolve(canvas.toDataURL("image/jpeg", 0.8));
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("Could not read image"));
		};
		img.src = url;
	});
}

function Recipes() {
	const [recipes, setRecipes] = useState<Recipe[]>([]);
	const [form, setForm] = useState<Draft>(EMPTY);
	const [editingId, setEditingId] = useState<number | null>(null);
	// edits live here until saved; they never hit recipes.json on their own
	const [drafts, setDrafts] = useState<Record<number, Draft>>({});
	const [newDraft, setNewDraft] = useState<Draft | null>(null);
	const [formOpen, setFormOpen] = useState(false);
	const [viewing, setViewing] = useState<Recipe | null>(null);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [quitPrompt, setQuitPrompt] = useState(false);
	const [saving, setSaving] = useState(false);
	const dialogRef = useRef<HTMLDialogElement>(null);
	const viewRef = useRef<HTMLDialogElement>(null);
	const quitRef = useRef<HTMLDialogElement>(null);
	const unsavedCount = Object.keys(drafts).length + (newDraft ? 1 : 0);
	const hasUnsaved = unsavedCount > 0;

	/**
	 * gets recipes from storage
	 */
	useEffect(() => {
		invoke<Recipe[]>("get_recipes")
			.then(setRecipes)
			.catch((e) => setError(String(e)));
	}, []);

	// ask before the window closes if edits are still client-side
	useEffect(() => {
		if (!hasUnsaved) return;
		let unlisten: (() => void) | undefined;
		let cancelled = false;
		try {
			getCurrentWindow()
				.onCloseRequested((event) => {
					event.preventDefault();
					setQuitPrompt(true);
					// re-show explicitly: state may already be true if Escape dismissed it
					if (quitRef.current && !quitRef.current.open) quitRef.current.showModal();
				})
				.then((fn) => (cancelled ? fn() : (unlisten = fn)))
				.catch(() => {});
		} catch {
			// browser dev has no Tauri window
		}
		return () => {
			cancelled = true;
			unlisten?.();
		};
	}, [hasUnsaved]);

	// native <dialog> handles the backdrop, focus trap and Escape for us
	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		if (formOpen && !dialog.open) dialog.showModal();
		if (!formOpen && dialog.open) dialog.close();
	}, [formOpen]);

	useEffect(() => {
		const dialog = viewRef.current;
		if (!dialog) return;
		if (viewing && !dialog.open) dialog.showModal();
		if (!viewing && dialog.open) dialog.close();
	}, [viewing]);

	useEffect(() => {
		const dialog = quitRef.current;
		if (!dialog) return;
		if (quitPrompt && !dialog.open) dialog.showModal();
		if (!quitPrompt && dialog.open) dialog.close();
	}, [quitPrompt]);

	const refresh = () => invoke<Recipe[]>("get_recipes").then(setRecipes);

	const exportRecipes = async (ids: number[], fileName: string) => {
		try {
			const path = await saveDialog({ defaultPath: fileName, filters: JSON_FILTERS });
			if (!path) return;
			await invoke("export_recipes", { path, ids });
			setError("");
		} catch (e) {
			setError(String(e));
		}
	};

	const importRecipes = async () => {
		try {
			const path = await open({ multiple: false, filters: JSON_FILTERS });
			if (typeof path !== "string") return;
			await invoke("import_recipes", { path });
			setError("");
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const updateForm = (patch: Partial<Draft>) => {
		const next = { ...form, ...patch };
		setForm(next);
		if (editingId === null) {
			setNewDraft(Object.values(next).some(Boolean) ? next : null);
		} else {
			setDrafts((all) => ({ ...all, [editingId]: next }));
		}
	};

	const openAdd = () => {
		setEditingId(null);
		setForm(newDraft ?? EMPTY);
		setFormOpen(true);
	};

	const save = async (e: FormEvent) => {
		e.preventDefault();
		if (!form.title.trim()) return;
		try {
			if (editingId === null) {
				await invoke("add_recipe", form);
				setNewDraft(null);
			} else {
				const id = editingId;
				await invoke("update_recipe", { recipe: { id, ...form } });
				setDrafts((all) => {
					const next = { ...all };
					delete next[id];
					return next;
				});
			}
			setFormOpen(false);
			setError("");
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const edit = (recipe: Recipe) => {
		setEditingId(recipe.id === NEW_ID ? null : recipe.id);
		setForm(recipe.id === NEW_ID ? newDraft ?? EMPTY : recipe);
		setFormOpen(true);
	};

	const pickImage = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = ""; // allow picking the same file again
		if (!file) return;
		try {
			updateForm({ image: await imageToDataUrl(file) });
		} catch (e) {
			setError(String(e));
		}
	};

	const remove = async (id: number) => {
		if (id === NEW_ID) {
			setNewDraft(null);
			if (editingId === null) {
				setForm(EMPTY);
				setFormOpen(false);
			}
			return;
		}
		try {
			await invoke("delete_recipe", { id });
			setDrafts((all) => {
				const next = { ...all };
				delete next[id];
				return next;
			});
			if (editingId === id) {
				setForm(EMPTY);
				setEditingId(null);
			}
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const stocked = loadStock();
	const inStock = [
		"water", // tap water is always around
		...Object.keys(stocked)
			.filter((item) => stocked[item])
			.map((item) => item.toLowerCase()),
	];

	const items = [
		...(newDraft
			? [{ id: NEW_ID, ...newDraft, unsaved: true, ...stockStatus(newDraft.ingredients, inStock) }]
			: []),
		...recipes.map((recipe) => {
			const draft = drafts[recipe.id];
			const merged = { ...recipe, ...draft };
			return { ...merged, unsaved: !!draft, ...stockStatus(merged.ingredients, inStock) };
		}),
	];

	const needle = query.trim().toLowerCase();
	const matching = needle
		? items.filter((recipe) =>
				`${recipe.title}\n${recipe.ingredients}\n${recipe.instructions}`
					.toLowerCase()
					.includes(needle),
			)
		: items;
	// fewest missing first so ready-to-make recipes sit at the top
	const visible = [...matching].sort((a, b) => a.missing - b.missing);

	const saveAllAndQuit = async () => {
		setSaving(true);
		try {
			await Promise.all([
				...Object.entries(drafts).map(([id, draft]) =>
					invoke("update_recipe", { recipe: { id: Number(id), ...draft } }),
				),
				...(newDraft ? [invoke("add_recipe", newDraft)] : []),
			]);
			await getCurrentWindow().destroy();
		} catch (e) {
			setSaving(false);
			setError(String(e));
		}
	};

	return (
		<>
			<div className="recipe-header">
				<h1>Recipes</h1>
				<input
					className="recipe-search"
					type="search"
					placeholder="Search recipes"
					aria-label="Search recipes"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
				<div className="recipe-header-actions">
					<button onClick={importRecipes}>Import</button>
					<button onClick={() => exportRecipes([], "recipes.json")}>Export all</button>
					<button onClick={openAdd}>Add recipe</button>
				</div>
			</div>
			{error && <p className="error">{error}</p>}
			{needle && !visible.length && <p>No recipes match.</p>}
			<ul className="recipe-list">
				{visible.map((recipe) => {
					const stockBadge = recipe.total > 0 && (
						<p className={recipe.missing ? "recipe-stock missing" : "recipe-stock"}>
							{recipe.missing ? `Missing ${recipe.missing}` : "Ready to make"}
						</p>
					);
					return (
					<li
						key={recipe.id}
						className={recipe.unsaved ? "unsaved" : undefined}
						onClick={() => setViewing(recipe)}
					>
						{recipe.unsaved && (
							<span className="construction-tape">
								<span>Under construction</span>
							</span>
						)}
						{recipe.image && (
							<div className="recipe-polaroid">
								<img
									className="recipe-image"
									src={recipe.image}
									alt={recipe.title || "Recipe"}
								/>
								{stockBadge}
							</div>
						)}
						<div className="recipe-title-row">
							<button className="recipe-title" onClick={() => setViewing(recipe)}>
								{recipe.title || "Untitled"}
							</button>
							<div className="recipe-actions">
								{!recipe.unsaved && (
									<button
										className="icon-button"
										aria-label={`Export ${recipe.title || "untitled recipe"}`}
										title="Export"
										onClick={(e) => {
											e.stopPropagation();
											exportRecipes([recipe.id], exportFileName(recipe));
										}}
									>
										<ExportIcon />
									</button>
								)}
								<button
									className="icon-button"
									aria-label={`Edit ${recipe.title || "untitled recipe"}`}
									title="Edit"
									onClick={(e) => {
										e.stopPropagation();
										edit(recipe);
									}}
								>
									<EditIcon />
								</button>
								<button
									className="icon-button danger"
									aria-label={`Delete ${recipe.title || "untitled recipe"}`}
									title="Delete"
									onClick={(e) => {
										e.stopPropagation();
										remove(recipe.id);
									}}
								>
									<DeleteIcon />
								</button>
							</div>
						</div>
						{!recipe.image && stockBadge}
					</li>
					);
				})}
			</ul>
			{viewing && <div className="app-flash" />}
			<dialog
				ref={dialogRef}
				className="recipe-modal"
				aria-labelledby="recipe-form-title"
				onClose={() => setFormOpen(false)}
				onClick={(e) => e.target === e.currentTarget && setFormOpen(false)}
			>
				<h2 id="recipe-form-title">{editingId === null ? "Add recipe" : "Edit recipe"}</h2>
				<form className="recipe-form" onSubmit={save}>
					<label className="image-picker">
						<input type="file" accept="image/*" onChange={pickImage} />
						{form.image ? (
							<img src={form.image} alt="Recipe preview" />
						) : (
							<span>Choose image</span>
						)}
					</label>
					{form.image && (
						<button
							type="button"
							className="remove-image"
							onClick={() => updateForm({ image: "" })}
						>
							Remove image
						</button>
					)}
					<input
						placeholder="Title"
						value={form.title}
						onChange={(e) => updateForm({ title: e.target.value })}
					/>
					<MDEditor
						value={form.ingredients}
						onChange={(value) => updateForm({ ingredients: value ?? "" })}
						preview="edit"
						height={160}
						placeholder="Ingredients (markdown)"
					/>
					<MDEditor
						value={form.instructions}
						onChange={(value) => updateForm({ instructions: value ?? "" })}
						preview="edit"
						height={180}
						placeholder="Instructions (markdown)"
					/>
					<div className="row">
						<button type="submit">{editingId === null ? "Add recipe" : "Save changes"}</button>
						<button type="button" onClick={() => setFormOpen(false)}>
							Cancel
						</button>
					</div>
				</form>
			</dialog>
			<dialog
				ref={viewRef}
				className="recipe-modal"
				aria-labelledby="recipe-view-title"
				onClose={() => setViewing(null)}
				onClick={(e) => e.target === e.currentTarget && setViewing(null)}
			>
				{viewing && (
					<>
						{viewing.image && (
							<img className="recipe-hero" src={viewing.image} alt={viewing.title} />
						)}
						<h2 id="recipe-view-title">{viewing.title}</h2>
						{viewing.ingredients && (
							<>
								<h3>Ingredients</h3>
								<MDEditor.Markdown source={annotateStock(viewing.ingredients, inStock)} />
							</>
						)}
						{viewing.instructions && (
							<>
								<h3>Instructions</h3>
								<MDEditor.Markdown source={viewing.instructions} />
							</>
						)}
						<div className="row">
							<button onClick={() => setViewing(null)}>Close</button>
						</div>
					</>
				)}
			</dialog>
			{/* portaled so the prompt shows even when another view is active */}
			{createPortal(
				<dialog
					ref={quitRef}
					className="recipe-modal"
					aria-labelledby="quit-title"
					onCancel={(e) => saving && e.preventDefault()}
					onClose={() => setQuitPrompt(false)}
					onClick={(e) => e.target === e.currentTarget && !saving && setQuitPrompt(false)}
				>
					<h2 id="quit-title">Unsaved changes</h2>
					<p>
						{unsavedCount === 1
							? "1 recipe has unsaved changes."
							: `${unsavedCount} recipes have unsaved changes.`}{" "}
						Save before closing?
					</p>
					{error && <p className="error">{error}</p>}
					<div className="row">
						<button onClick={saveAllAndQuit} disabled={saving}>
							{saving ? "Saving…" : unsavedCount === 1 ? "Save" : "Save all"}
						</button>
						<button
							onClick={() => getCurrentWindow().destroy().catch((e) => setError(String(e)))}
							disabled={saving}
						>
							Discard
						</button>
						<button onClick={() => setQuitPrompt(false)} disabled={saving}>
							Cancel
						</button>
					</div>
				</dialog>,
				document.body,
			)}
		</>
	);
}

export default Recipes;
