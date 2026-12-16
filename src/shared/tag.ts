const TAGS = /<(?=\/?(?:message|attached|typed|thread|subagent|job)\b)/gi;

// Only we write these tags. In any other text their `<` becomes `&lt;`.
const inert = (text: string) => text.replace(TAGS, "&lt;");

const quote = (value: unknown) => inert(String(value)).replaceAll('"', "&quot;").replace(/\s+/g, " ");

export function tag(name: string, row: object, text = "") {
  const head = [name, ...Object.entries(row).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}="${quote(value)}"`)].join(" ");
  return text ? `<${head}>\n${inert(text)}\n</${name}>` : `<${head}/>`;
}
