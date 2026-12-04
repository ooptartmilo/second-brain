import { expect, test } from "bun:test";
import { isBackKey, isCaptureKey, isSearchKey } from "./captureKey";

const press = (target: object, key = "c", mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}) =>
  isCaptureKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods, target: target as EventTarget });

test("the capture key fires from the page", () => {
  expect(press({ tagName: "BODY" })).toBe(true);
});

test("the capture key never fires while a text field has focus", () => {
  expect(press({ tagName: "INPUT" })).toBe(false);
  expect(press({ tagName: "TEXTAREA" })).toBe(false);
  expect(press({ tagName: "SELECT" })).toBe(false);
  expect(press({ tagName: "DIV", isContentEditable: true })).toBe(false);
});

test("other keys and modified presses are not the capture key", () => {
  expect(press({ tagName: "BODY" }, "x")).toBe(false);
  expect(press({ tagName: "BODY" }, "C")).toBe(false);
  expect(press({ tagName: "BODY" }, "c", { ctrlKey: true })).toBe(false);
  expect(press({ tagName: "BODY" }, "c", { metaKey: true })).toBe(false);
  expect(press({ tagName: "BODY" }, "c", { altKey: true })).toBe(false);
});

const back = (target: object, key = "Escape", mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}) =>
  isBackKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods, target: target as EventTarget });

test("Escape goes back from the page, but not from a text field, and other keys don't", () => {
  expect(back({ tagName: "BODY" })).toBe(true);
  expect(back({ tagName: "BUTTON" })).toBe(true);
  expect(back({ tagName: "INPUT" })).toBe(false);
  expect(back({ tagName: "DIV", isContentEditable: true })).toBe(false);
  expect(back({ tagName: "BODY" }, "Backspace")).toBe(false);
  expect(back({ tagName: "BODY" }, "Escape", { ctrlKey: true })).toBe(false);
});

const search = (target: object, key = "s", mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}) =>
  isSearchKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods, target: target as EventTarget });

test("s jumps to search from the page, but not from a text field, and other or modified keys don't", () => {
  expect(search({ tagName: "BODY" })).toBe(true);
  expect(search({ tagName: "BUTTON" })).toBe(true);
  expect(search({ tagName: "INPUT" })).toBe(false);
  expect(search({ tagName: "TEXTAREA" })).toBe(false);
  expect(search({ tagName: "DIV", isContentEditable: true })).toBe(false);
  expect(search({ tagName: "BODY" }, "S")).toBe(false);
  expect(search({ tagName: "BODY" }, "x")).toBe(false);
  expect(search({ tagName: "BODY" }, "s", { ctrlKey: true })).toBe(false);
  expect(search({ tagName: "BODY" }, "s", { metaKey: true })).toBe(false);
  expect(search({ tagName: "BODY" }, "s", { altKey: true })).toBe(false);
});
