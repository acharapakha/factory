// Emit only the operations served by the two OpenAPI documents. All types and guards come from the schema generator.
import type { Operation } from "./http.ts";
import { type Authored, isObject } from "./schemas.ts";

export function queryOf(o: Operation) {
  if (o.path === "/v1/projects/{projectId}/work/{id}/context") return "depth";
  if (o.path === "/v1/projects/{projectId}/work/{id}/spend") return "scope";
  return undefined;
}

export function envelope(o: Operation) {
  return o.scope === "instance" ? "MachineCommand" : "Command";
}

function methodName({ operationId }: Operation) {
  return operationId.charAt(0).toLowerCase() + operationId.slice(1);
}

export function renderSdk(rows: readonly Operation[], schemas: readonly Authored[]): string {
  const byId = new Map(schemas.map((s) => [String(s.schema.$id), s]));
  const imports = new Map<string, Set<string>>();
  function use(module: string, name: string) {
    const members = imports.get(module) ?? new Set<string>();
    members.add(name);
    imports.set(module, members);
  }
  function guard(id: string) {
    const s = byId.get(id);
    if (!s) throw new Error(`Missing schema ${id}`);
    use(`../generated/validators/${s.module ?? s.family}.js`, `validate${s.name}`);
    return s.name;
  }
  const methods = rows.map((o) => {
    const params: string[] = [];
    const checks: string[] = [];
    const bindings: string[] = [];
    const output = guard(o.outputSchemaId);
    let path = o.path.replace(/\{(\w+)\}/g, (_, name: string) => {
      if (name !== "projectId") params.push(`${name}:string`);
      if (name === "commandId") bindings.push("result.commandId !== commandId");
      return `\${segment(${name})}`;
    });
    const query = queryOf(o);
    if (query) {
      const properties = byId.get(o.outputSchemaId)?.schema.properties;
      const field = isObject(properties) ? properties[query] : undefined;
      if (!isObject(field)) throw new Error(`Missing query field ${query}`);
      use("../generated/index.ts", `type ${output}`);
      params.push(`${query}: ${output}["${query}"]`);
      path += `?${query}=\${${query}}`;
      if (query === "depth") {
        if (typeof field.minimum !== "number" || typeof field.maximum !== "number")
          throw new Error("Missing depth bounds");
        checks.push(`!Number.isInteger(depth) || depth < ${field.minimum} || depth > ${field.maximum}`);
        bindings.push("result.itemRef !== id", "result.depth !== depth");
      } else {
        if (!Array.isArray(field.enum)) throw new Error("Missing spend scopes");
        checks.push(`!${JSON.stringify(field.enum)}.includes(scope)`);
        bindings.push("result.rootItemId !== id", "result.scope !== scope");
      }
    }
    if (o.inputSchemaId) {
      const template = envelope(o);
      const input = guard(o.inputSchemaId);
      use("../src/generics.ts", `type ${template}`);
      use("../generated/index.ts", `type ${input}`);
      use("../src/rules.ts", "checkRules");
      params.push(`body:${template}<${input},"${o.inputSchemaId}">`);
      // Derive the closed envelope from the same template used for the request body.
      const schema = byId.get(`urn:factory:commands:${template}:1`)?.schema;
      if (!schema || !isObject(schema.properties) || !Array.isArray(schema.required))
        throw new Error(`Invalid ${template}`);
      checks.push(
        "!body",
        `Object.keys(body).some(key=>!${JSON.stringify(Object.keys(schema.properties))}.includes(key))`,
        `body.schemaId!=="${o.inputSchemaId}"`,
        `!validate${input}(body.payload)`,
      );
      for (const [key, field] of Object.entries(schema.properties)) {
        if (key === "schemaId" || key === "payload") continue;
        if (!isObject(field) || typeof field.$ref !== "string") throw new Error(`Unsupported field ${template}.${key}`);
        const bad = `!validate${guard(field.$ref)}(body.${key})`;
        checks.push(schema.required.includes(key) ? bad : `(body.${key}!==undefined && ${bad})`);
      }
      checks.push("checkRules(body).length");
      bindings.push("result.commandId !== body.commandId", "result.originalSchemaId !== body.schemaId");
    }
    const name = methodName(o);
    const url = path.includes("$") ? `\`${path}\`` : JSON.stringify(path);
    return `async function ${name}(${params.join(",")}) {
      ${checks.length ? `if(${checks.join("||")}) throw new TypeError("Invalid request");` : ""}
      const result=await request(${url},"${o.method}",${o.status},validate${output}${o.inputSchemaId ? ",body" : ""});
      ${bindings.length ? `if(${bindings.join("||")}) throw new Error("Invalid response target");` : ""}
      return result;
    }`;
  });
  const names = rows.map(methodName);
  return `// Generated from http/operations.yaml. Do not edit.
  ${[...imports.keys()]
    .sort()
    .map((m) => {
      const members = [...(imports.get(m) ?? [])].sort();
      return members.every((n) => n.startsWith("type "))
        ? `import type {${members.map((n) => n.slice(5)).join(",")}} from "${m}";`
        : `import {${members.join(",")}} from "${m}";`;
    })
    .join("\n")}
  import {type ClientOptions,poll,segment,transport} from "../src/http.ts";

  export function createClient(options:ClientOptions){
    const {projectId,signal}=options;
    const request=transport(options);
    ${methods.join("\n")}
    function awaitDisposition(commandId:string){
      return projectId===undefined ? poll(()=>getMachineCommand(commandId),signal) : poll(()=>getCommand(commandId),signal);
    }
    return {${names.join(",")},awaitDisposition};
  }`;
}
