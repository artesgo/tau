import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { CloseIcon } from "../icons/CloseIcon";
import { PlusIcon } from "../icons/PlusIcon";
import { insertPasted, parseList, serializeList, type Block } from "./list";

// edits a recipe list (ingredients or instructions) as one input per line plus
// section headings; onChange receives the markdown the app stores
export function ListEditor({
	value,
	onChange,
	label,
}: {
	value: string;
	onChange: (markdown: string) => void;
	label: string;
}) {
	const blocks = parseList(value);
	const [focus, setFocus] = useState<number | null>(null);
	const inputs = useRef<(HTMLInputElement | null)[]>([]);
	const lower = label.toLowerCase();

	// focus lands on the row a "+" button just created
	useEffect(() => {
		if (focus === null) return;
		inputs.current[focus]?.focus();
		setFocus(null);
	}, [focus]);

	const set = (next: Block[]) => onChange(serializeList(next));

	const update = (index: number, text: string) =>
		set(blocks.map((block, i) => (i === index ? { ...block, text } : block)));

	// insert right below this row, not just at the end of the list
	const insertItem = (index: number) => {
		const next = [...blocks];
		next.splice(index + 1, 0, { kind: "item", text: "", done: false });
		set(next);
		setFocus(index + 1);
	};

	const remove = (index: number) => {
		const next = [...blocks];
		next.splice(index, 1);
		set(next);
	};

	// multi-line pastes become one row per line; single-line ones paste
	// normally except at the bottom, where a fresh row follows either way
	const paste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
		const text = e.clipboardData.getData("text");
		if (!text.includes("\n") && index !== blocks.length - 1) return;
		e.preventDefault();
		let next = insertPasted(blocks, index, text);
		// pasting into the last row leaves a fresh row below to keep typing in
		if (index === blocks.length - 1) {
			next = [...next, { kind: "item", text: "", done: false }];
			setFocus(next.length - 1);
		}
		set(next);
	};

	const append = (block: Block) => {
		set([...blocks, block]);
		setFocus(blocks.length);
	};

	return (
		<div className="list-editor">
			{blocks.map((block, i) => {
				// rows under a section sit slightly right of its title
				const underSection = blocks
					.slice(0, i)
					.some((earlier) => earlier.kind === "section");
				return block.kind === "section" ? (
					<div key={i} className="list-row">
						<input
							ref={(el) => {
								inputs.current[i] = el;
							}}
							className="list-section-input"
							value={block.text}
							placeholder="Section name"
							aria-label={`${label} section name`}
							onChange={(e) => update(i, e.target.value)}
							onPaste={(e) => paste(i, e)}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									insertItem(i);
								}
							}}
						/>
						<button
							type="button"
							className="icon-button"
							aria-label={`Add ${lower} in this section`}
							title={`Add ${lower}`}
							onClick={() => insertItem(i)}
						>
							<PlusIcon />
						</button>
						<button
							type="button"
							className="icon-button danger"
							aria-label="Remove section"
							title="Remove section"
							onClick={() => remove(i)}
						>
							<CloseIcon />
						</button>
					</div>
				) : (
					<div key={i} className={underSection ? "list-row indented" : "list-row"}>
						<input
							ref={(el) => {
								inputs.current[i] = el;
							}}
							value={block.text}
							placeholder={label}
							aria-label={`${label} ${i + 1}`}
							onChange={(e) => update(i, e.target.value)}
							onPaste={(e) => paste(i, e)}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									insertItem(i);
								}
							}}
						/>
						<button
							type="button"
							className="icon-button"
							aria-label={`Add ${lower} below`}
							title={`Add ${lower} below`}
							onClick={() => insertItem(i)}
						>
							<PlusIcon />
						</button>
						<button
							type="button"
							className="icon-button danger"
							aria-label={`Remove ${lower}`}
							title="Remove"
							onClick={() => remove(i)}
						>
							<CloseIcon />
						</button>
					</div>
				);
			})}
			<div className="row">
				<button type="button" onClick={() => append({ kind: "item", text: "", done: false })}>
					Add {lower}
				</button>
				<button type="button" onClick={() => append({ kind: "section", text: "", level: 2 })}>
					Add section
				</button>
			</div>
		</div>
	);
}
