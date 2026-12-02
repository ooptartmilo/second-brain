import { expect, test } from "bun:test";
import { isCaptureKey } from "./captureKey";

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
