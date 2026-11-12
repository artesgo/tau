import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import MDEditor from "@uiw/react-md-editor/nohighlight";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { CartIcon } from "../icons/CartIcon";
import { CloseIcon } from "../icons/CloseIcon";
import { CookIcon } from "../icons/CookIcon";
import { DeleteIcon } from "../icons/DeleteIcon";
import { EditIcon } from "../icons/EditIcon";
import { ExportIcon } from "../icons/ExportIcon";
import { loadCart, saveCart } from "./cart";
import { isBackdropClick } from "./dialog";
import { HISTORY_KEY, historyLine, loadHistory, recordCook } from "./history";
import { compactList } from "./list";
import { ListEditor } from "./ListEditor";
import "./recipes.css";
import {
	annotateStock,
	loadStock,
	missingItems,
	notifyPantry,
	stockStatus,
	stockedNames,
	type Category,
} from "./stock";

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

const JSON_FILTERS = [{ name: "Recipe JSON", extensions: ["json"] }];

// recipe titles can contain characters a file name cannot
function exportFileName(recipe: Recipe) {
	return `${recipe.title.replace(/[^\w\- ]+/g, "").trim() || "recipe"}.json`;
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
	const [history, setHistory] = useState(loadHistory);
	const [showFloatingActions, setShowFloatingActions] = useState(false);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [quitPrompt, setQuitPrompt] = useState(false);
	const [saving, setSaving] = useState(false);
	const [transfer, setTransfer] = useState<
		{ mode: "import" } | { mode: "export"; ids: number[]; fileName: string } | null
	>(null);
	const [importText, setImportText] = useState("");
	const dialogRef = useRef<HTMLDialogElement>(null);
	const viewRef = useRef<HTMLDialogElement>(null);
	const quitRef = useRef<HTMLDialogElement>(null);
	const transferRef = useRef<HTMLDialogElement>(null);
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

	// shortcut: cook history lives in this webview's localStorage like stock
	// and ratings, so it is lost when webview data is cleared; move to the
	// backend if that becomes a problem.
	useEffect(() => {
		localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
	}, [history]);

	const cook = (recipe: Recipe) => {
		// unsaved drafts share the id NEW_ID, so their cooks can't be told apart
		if (recipe.id === NEW_ID) return;
		setHistory((all) => recordCook(all, recipe.id));
	};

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
		if (viewing && !dialog.open) {
			dialog.showModal();
			// showModal focuses the first focusable control — the Close button
			// at the bottom — and scrolls it into view; undo that scroll
			dialog.scrollTop = 0;
		}
		if (!viewing && dialog.open) dialog.close();
	}, [viewing]);

	// the floating action icons appear only while the bottom action row is
	// scrolled out of view; position:sticky keeps them pinned (see recipes.css)
	useEffect(() => {
		const dialog = viewRef.current;
		if (!viewing || !dialog) return;
		const update = () =>
			setShowFloatingActions(
				dialog.scrollHeight - dialog.scrollTop - dialog.clientHeight > 120,
			);
		update();
		dialog.addEventListener("scroll", update, { passive: true });
		// the hero image grows after open without firing any scroll event
		const observer = new ResizeObserver(update);
		for (const child of dialog.children) observer.observe(child);
		return () => {
			dialog.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [viewing]);

	useEffect(() => {
		const dialog = quitRef.current;
		if (!dialog) return;
		if (quitPrompt && !dialog.open) dialog.showModal();
		if (!quitPrompt && dialog.open) dialog.close();
	}, [quitPrompt]);

	useEffect(() => {
		const dialog = transferRef.current;
		if (!dialog) return;
		if (transfer && !dialog.open) dialog.showModal();
		if (!transfer && dialog.open) dialog.close();
	}, [transfer]);

	// the open recipe's missing ingredients, resolved against the pantry
	// catalog; unmatched lines join the cart as uncategorized
	const addToCart = async () => {
		if (!viewing) return;
		try {
			const categories = await invoke<Category[]>("get_ingredients");
			const { items, unmapped } = missingItems(viewing.ingredients, categories, inStock);
			const cart = loadCart();
			const names = new Set(cart.map((item) => item.name.toLowerCase()));
			const recipe = viewing.title.trim() || "Untitled";
			for (const item of [...items, ...unmapped.map((name) => ({ name, category: null }))]) {
				if (names.has(item.name.toLowerCase())) continue;
				cart.push({ ...item, recipe });
				names.add(item.name.toLowerCase());
			}
			saveCart(cart);
			setViewing(null);
			setError("");
		} catch (e) {
			setError(String(e));
		}
	};

	// backend reads after every save, delete and import flow through here, so
	// this also tells the nav's shopping badge the recipes changed
	const refresh = () =>
		invoke<Recipe[]>("get_recipes").then((all) => {
			setRecipes(all);
			notifyPantry();
		});

	const requestExport = (ids: number[], fileName: string) => {
		setError("");
		setTransfer({ mode: "export", ids, fileName });
	};

	const copyExport = async () => {
		if (transfer?.mode !== "export") return;
		try {
			const raw = await invoke<string>("export_recipes_json", { ids: transfer.ids });
			await navigator.clipboard.writeText(raw);
			setError("");
			setTransfer(null);
		} catch (e) {
			setError(String(e));
		}
	};

	const saveExport = async () => {
		if (transfer?.mode !== "export") return;
		try {
			const path = await saveDialog({
				defaultPath: transfer.fileName,
				filters: JSON_FILTERS,
			});
			if (!path) return;
			await invoke("export_recipes", { path, ids: transfer.ids });
			setError("");
			setTransfer(null);
		} catch (e) {
			setError(String(e));
		}
	};

	const openImport = () => {
		setError("");
		setImportText("");
		setTransfer({ mode: "import" });
	};

	const importFromFile = async () => {
		try {
			const path = await open({ multiple: false, filters: JSON_FILTERS });
			if (typeof path !== "string") return;
			await invoke("import_recipes", { path });
			setError("");
			setTransfer(null);
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const importFromText = async () => {
		try {
			await invoke("import_recipes_json", { raw: importText });
			setError("");
			setTransfer(null);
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
		// blank editor rows must not reach the stored markdown
		const payload = {
			...form,
			ingredients: compactList(form.ingredients),
			instructions: compactList(form.instructions),
		};
		try {
			if (editingId === null) {
				await invoke("add_recipe", payload);
				setNewDraft(null);
			} else {
				const id = editingId;
				await invoke("update_recipe", { recipe: { id, ...payload } });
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

	const inStock = stockedNames(loadStock());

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
	// export all follows the search: only the saved recipes currently shown
	const visibleIds = visible.filter((recipe) => recipe.id !== NEW_ID).map((recipe) => recipe.id);

	const viewingMade = viewing ? historyLine(history[viewing.id]) : null;
	// nothing to buy when every ingredient line is already in stock
	const viewingReady = viewing
		? stockStatus(viewing.ingredients, inStock).missing === 0
		: false;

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
		<div className="recipe">
			<h1>Recipes</h1>
			<div className="recipe-header">
				<div className="recipe-header-actions">
					<button onClick={openImport}>Import</button>
					<button
						onClick={() => requestExport(visibleIds, "recipes.json")}
						disabled={!visibleIds.length}
					>
						Export all
					</button>
				</div>
				<div className="recipe-header-actions">
					<input
						className="recipe-search"
						type="search"
						placeholder="Search recipes"
						aria-label="Search recipes"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
					<button onClick={openAdd}>Add recipe</button>
				</div>
			</div>
			{error && <p className="error">{error}</p>}
			{needle && !visible.length && <p>No recipes match.</p>}
			<ul className="recipe-list">
				{visible.map((recipe) => {
					const stockBadge = recipe.total > 0 && (
						<p
							className={
								recipe.missing ? "recipe-stock missing" : "recipe-stock"
							}
						>
							{recipe.missing ? `Missing ${recipe.missing}` : "Ready to make"}
						</p>
					);
					const made = historyLine(history[recipe.id]);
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
								<button
									className="recipe-title"
									onClick={() => setViewing(recipe)}
								>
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
												requestExport([recipe.id], exportFileName(recipe));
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
							{made && <p className="recipe-history">{made}</p>}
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
				onClick={(e) => isBackdropClick(e) && setFormOpen(false)}
			>
				<h2 id="recipe-form-title">
					{editingId === null ? "Add recipe" : "Edit recipe"}
				</h2>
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
					<h3>Ingredients</h3>
					<ListEditor
						label="Ingredient"
						value={form.ingredients}
						onChange={(ingredients) => updateForm({ ingredients })}
					/>
					<h3>Instructions</h3>
					<ListEditor
						label="Instruction"
						value={form.instructions}
						onChange={(instructions) => updateForm({ instructions })}
					/>
					<div className="row">
						<button type="submit">
							{editingId === null ? "Add recipe" : "Save changes"}
						</button>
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
				onClick={(e) => isBackdropClick(e) && setViewing(null)}
			>
				{viewing && (
					<>
						{viewing.image && (
							<img
								className="recipe-hero"
								src={viewing.image}
								alt={viewing.title}
							/>
						)}
						<h2 id="recipe-view-title">{viewing.title}</h2>
						{viewingMade && <p className="recipe-history">{viewingMade}</p>}
						{viewing.ingredients && (
							<>
								<h3>Ingredients</h3>
								<MDEditor.Markdown
									source={annotateStock(viewing.ingredients, inStock)}
								/>
							</>
						)}
						{viewing.instructions && (
							<>
								<h3>Instructions</h3>
								<MDEditor.Markdown source={viewing.instructions} />
							</>
						)}
						<div className="row">
							{viewing.id !== NEW_ID && (
								<button onClick={() => cook(viewing)}>Cook</button>
							)}
							<button onClick={() => setViewing(null)}>Close</button>
							{!viewingReady && (
								<button onClick={() => addToCart()}>Shop</button>
							)}
						</div>
						{showFloatingActions && (
							<div className="floating-actions">
								{viewing.id !== NEW_ID && (
									<button
										className="floating-action floating-cook"
										aria-label="Cook"
										title="Cook"
										onClick={() => cook(viewing)}
									>
										<CookIcon />
									</button>
								)}
								<button
									className="floating-action"
									aria-label="Close recipe"
									title="Close recipe"
									onClick={() => setViewing(null)}
								>
									<CloseIcon />
								</button>
								{!viewingReady && (
									<button
										className="floating-action floating-shop"
										aria-label="Shop"
										title="Shop"
										onClick={() => addToCart()}
									>
										<CartIcon />
									</button>
								)}
							</div>
						)}
					</>
				)}
			</dialog>
			<dialog
				ref={transferRef}
				className="recipe-modal"
				aria-labelledby="transfer-title"
				onClose={() => setTransfer(null)}
				onClick={(e) => isBackdropClick(e) && setTransfer(null)}
			>
				{transfer?.mode === "import" && (
					<>
						<h2 id="transfer-title">Import recipes</h2>
						<p>Paste recipe JSON below, or choose a file.</p>
						<textarea
							className="recipe-import-text"
							rows={12}
							aria-label="Recipe JSON"
							value={importText}
							onChange={(e) => setImportText(e.target.value)}
						/>
						{error && <p className="error">{error}</p>}
						<div className="row">
							<button onClick={importFromText} disabled={!importText.trim()}>
								Import
							</button>
							<button onClick={importFromFile}>Import file</button>
							<button onClick={() => setTransfer(null)}>Cancel</button>
						</div>
					</>
				)}
				{transfer?.mode === "export" && (
					<>
						<h2 id="transfer-title">Export recipes</h2>
						<p>Copy the JSON to the clipboard or save it to a file.</p>
						{error && <p className="error">{error}</p>}
						<div className="row">
							<button onClick={copyExport}>Copy to clipboard</button>
							<button onClick={saveExport}>Save to file</button>
							<button onClick={() => setTransfer(null)}>Cancel</button>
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
					onClick={(e) => isBackdropClick(e) && !saving && setQuitPrompt(false)}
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
							onClick={() =>
								getCurrentWindow()
									.destroy()
									.catch((e) => setError(String(e)))
							}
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
		</div>
	);
}

export default Recipes;
