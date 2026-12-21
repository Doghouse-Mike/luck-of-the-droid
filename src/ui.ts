import { ButtonComponent } from "obsidian";

/** Destructive button style (Obsidian 1.13+). */
export function destructive(b: ButtonComponent) {
  return b.setDestructive();
}
