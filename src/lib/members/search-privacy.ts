const phoneShape = /^[+\d().\s-]+$/;

export function couldBeContactSearch(value: string) {
  return value.includes("@") || (phoneShape.test(value) && value.replace(/[^0-9]/g, "").length >= 3);
}

export function publicMemberSearch(value: string) {
  return couldBeContactSearch(value) ? "" : value;
}

export function privateContactSearch(value: FormDataEntryValue | null, phoneOnly = false) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) return null;
  if (!phoneOnly && text.includes("@") && !/\s/.test(text)) return text;
  const digits = text.replace(/[^0-9]/g, "");
  return phoneShape.test(text) && digits.length >= 3 && digits.length <= 15 ? digits : null;
}
