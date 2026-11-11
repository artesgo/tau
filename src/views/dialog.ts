import type { MouseEvent } from "react";

// clicks on the ::backdrop, the dialog's own padding and the margins between
// its children all report the <dialog> itself as the event target, so target
// checks can't tell them apart; only the coordinates can
export function isBackdropClick(e: MouseEvent<HTMLDialogElement>): boolean {
	if (e.target !== e.currentTarget) return false;
	const box = e.currentTarget.getBoundingClientRect();
	return (
		e.clientX < box.left ||
		e.clientX > box.right ||
		e.clientY < box.top ||
		e.clientY > box.bottom
	);
}
