// Emit only the operations served by the two OpenAPI documents. All types and guards come from the schema generator.
import type { Operation } from "./http.ts";
import { type Authored, isObject, type JsonObject } from "./schemas.ts";

export function queryOf(o: Operation) {
  if (o.path === "/v1/projects/{projectId}/work/{id}/context") return "depth";
  if (o.path === "/v1/projects/{projectId}/work/{id}/spend") return "scope";
  return undefined;
}

export function pathParameterNames(path: string): string[] {
  return Array.from(path.matchAll(/\{(\w+)\}/g), (match) => String(match[1]));
}

// Reads take either a complete path input or a flat collection filter.
export function readFields(o: Operation, schema: JsonObject | undefined) {
  if (schema?.type !== "object" || schema.additionalProperties !== false || !isObject(schema.properties)) return;
  const path = pathParameterNames(o.path).filter(
    (name) =>
      name !== "projectId" &&
      !(name === "id" && (o.path.endsWith("/work/{id}/conversation") || o.operationId === "GetHumanStep")),
  );
  const props = Object.entries(schema.properties);
  const required = Array.isArray(schema.required) ? schema.required : [];
  if (path.length && path.length !== props.length) return;
  if (
    props.some(
      ([name, field]) =>
        !/^[a-z][A-Za-z0-9]*$/.test(name) ||
        !isObject(field) ||
        (path.length
          ? !path.includes(name) || !required.includes(name) || field.$ref !== "urn:factory:common:Id:1"
          : field.type !== "string" &&
            field.type !== "integer" &&
            field.$ref !== "urn:factory:common:Id:1" &&
            field.$ref !== "urn:factory:common:RunId:1" &&
            field.$ref !== "urn:factory:common:ItemId:1" &&
            field.$ref !== "urn:factory:settings:SettingsKey:1"),
    )
  )
    return;
  return props.map(([name]) => ({ name, in: path.length ? "path" : "query", required: required.includes(name) }));
}

// Only bind a targeted read when the result identifies one unambiguous ID of the route's kind.
export function targetField(path: string, schema: JsonObject): string | undefined {
  const { properties, required } = schema;
  if (!isObject(properties) || !Array.isArray(required)) return undefined;
  const hasId = (key: string) => {
    const field = properties[key];
    return required.includes(key) && isObject(field) && field.$ref === "urn:factory:common:Id:1";
  };
  if (path.endsWith("/human-steps/{id}/details")) {
    const view = properties.view;
    return required.includes("view") && isObject(view) && view.$ref === "urn:factory:human-desk:HumanStepView:1"
      ? "view.stepId"
      : undefined;
  }
  if (path.endsWith("/approvals/{id}")) {
    const scope = properties.scope;
    return required.includes("scope") && isObject(scope) && scope.$ref === "urn:factory:security:ApprovalScope:1"
      ? "scope.approvalId"
      : undefined;
  }
  if (path.endsWith("/inbox/{entryId}/evidence/{id}"))
    return hasId("entryId") && hasId("memberId") ? "memberId" : undefined;
  for (const [suffix, field] of [
    ["/inbox/{entryId}", "entryId"],
    ["/approvals/{id}/challenge", "approvalId"],
    ["/approvals/{id}/question", "approvalId"],
    ["/approvals/{id}/mark", "approvalId"],
    ["/approvals/{id}/returns", "approvalId"],
    ["/tickets/{id}", "key"],
    ["/human-steps/{id}", "stepId"],
    ["/queue/{requestId}", "requestId"],
  ] as const)
    if (path.endsWith(suffix)) return hasId(field) ? field : undefined;
  const kind =
    path.includes("/work/{id}") || path.endsWith("/items/{id}/result") || path.endsWith("/items/{id}/research")
      ? "ItemId"
      : path.includes("/runs/{id}")
        ? "RunId"
        : undefined;
  if (!kind) return undefined;
  const candidates = kind === "RunId" ? ["runId"] : path.endsWith("/spend") ? ["rootItemId"] : ["itemId", "itemRef"];
  const fields = candidates.filter((key) => {
    const field = properties[key];
    return required.includes(key) && isObject(field) && field.$ref === `urn:factory:common:${kind}:1`;
  });
  return fields.length === 1 ? fields[0] : undefined;
}

export function envelope(o: Operation) {
  return o.scope === "instance" && !o.reservedTenant ? "MachineCommand" : "Command";
}

export function jsonRequestId(input: JsonObject | undefined, output: JsonObject | undefined) {
  const hasRequestId = (schema: JsonObject | undefined) => {
    const field = isObject(schema?.properties) ? schema.properties.requestId : undefined;
    return (
      schema?.type === "object" &&
      Array.isArray(schema.required) &&
      schema.required.includes("requestId") &&
      isObject(field) &&
      field.type === "string" &&
      field.format === "uuid"
    );
  };
  return hasRequestId(input) && hasRequestId(output) ? "requestId" : undefined;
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
    if (o.binaryUpload) return "uploadEnrollmentSecret";
    const params: string[] = [];
    const checks: string[] = [];
    const bindings: string[] = [];
    const output = guard(o.outputSchemaId);
    const inputSchema = o.inputSchemaId ? byId.get(o.inputSchemaId)?.schema : undefined;
    let setup = "";
    let path = o.path.replace(/\{(\w+)\}/g, (_, name: string) => {
      if (name !== "projectId") params.push(`${name}:string`);
      if (name === "commandId") bindings.push("result.commandId === commandId");
      if (name === "challengeId") bindings.push("result.challengeId === challengeId");
      if (name === "entryId" && o.method === "GET") {
        bindings.push("result.entryId === entryId");
        if (o.path.endsWith("/inbox/{entryId}")) bindings.push('result.body.value.variant === "inline"');
      }
      if ((name === "id" || name === "requestId") && o.method === "GET") {
        const field = targetField(o.path, byId.get(o.outputSchemaId)?.schema ?? {});
        if (!field) throw new Error(`Missing response target for ${o.operationId}`);
        bindings.push(`result.${field} === ${name}`);
      }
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
      if (query === "depth" && field.type === "integer") {
        if (typeof field.minimum !== "number" || typeof field.maximum !== "number")
          throw new Error("Missing depth bounds");
        checks.push(`!Number.isInteger(depth) || depth < ${field.minimum} || depth > ${field.maximum}`);
      } else {
        if (!Array.isArray(field.enum)) throw new Error(`Missing query choices for ${query}`);
        checks.push(`!${JSON.stringify(field.enum)}.includes(${query})`);
      }
      bindings.push(`result.${query} === ${query}`);
    }
    if (o.inputSchemaId && o.method === "GET") {
      const input = guard(o.inputSchemaId);
      const fields = readFields(o, inputSchema);
      if (!fields) throw new Error(`Invalid read input for ${o.operationId}`);
      if (fields.some((field) => field.in === "path")) {
        checks.push(`!validate${input}({${fields.map((field) => field.name).join(",")}})`);
      } else {
        use("../generated/index.ts", `type ${input}`);
        params.push(`filters: ${input}${fields.some((field) => field.required) ? "" : " = {}"}`);
        checks.push(`!validate${input}(filters)`);
        if (o.operationId === "GetEffectiveSettings")
          bindings.push(
            "result.projectId === projectId",
            "(filters.key === undefined || (result.settings.length <= 1 && result.settings.every(({key}) => key === filters.key)))",
          );
        if (input === "InstanceSettingsExplainRequest")
          bindings.push("result.key === filters.key", "result.member === filters.member");
        if (o.path.endsWith("/work/{id}/conversation")) bindings.push("result.runId === filters.runId");
        setup = `const query = new URLSearchParams();
          for (const [name, value] of Object.entries(filters)) {
            if (value !== undefined) query.set(name, String(value));
          }`;
        path += `\${query.size ? \`?\${query.toString()}\` : ""}`;
      }
    }
    const hasBody = o.inputSchemaId !== undefined && o.method !== "GET";
    if (o.inputSchemaId && o.plainJson) {
      const input = guard(o.inputSchemaId);
      use("../generated/index.ts", `type ${input}`);
      use("../src/rules.ts", "checkRules");
      params.push(`body:${input}`);
      checks.push(
        `!validate${input}(body) || checkRules(body, { schemaId: ${JSON.stringify(o.inputSchemaId)} }).length`,
      );
      const field = jsonRequestId(inputSchema, byId.get(o.outputSchemaId)?.schema);
      if (field) bindings.push(`result.${field} === body.${field}`);
    } else if (o.inputSchemaId && hasBody) {
      const template = envelope(o);
      const input = guard(o.inputSchemaId);
      use("../src/generics.ts", `type ${template}`);
      use("../generated/index.ts", `type ${input}`);
      use("../src/rules.ts", "checkRules");
      const type = `${template}<${input},"${o.inputSchemaId}">`;
      params.push(
        `body:${o.requiresRevision ? `${type} & { expectedRevision: string }` : o.payloadRevision ? `Omit<${type}, "expectedRevision">` : type}`,
      );
      // Derive the closed envelope from the same template used for the request body.
      const schema = byId.get(`urn:factory:commands:${template}:1`)?.schema;
      if (!schema || !isObject(schema.properties) || !Array.isArray(schema.required))
        throw new Error(`Invalid ${template}`);
      checks.push(
        "!body",
        `Object.keys(body).some(key=>!${JSON.stringify(Object.keys(schema.properties).filter((key) => key !== "expectedRevision" || !o.payloadRevision))}.includes(key))`,
        `body.schemaId!=="${o.inputSchemaId}"`,
        `!validate${input}(body.payload)`,
      );
      for (const [key, field] of Object.entries(schema.properties)) {
        if (key === "schemaId" || key === "payload" || (key === "expectedRevision" && o.payloadRevision)) continue;
        if (!isObject(field) || typeof field.$ref !== "string") throw new Error(`Unsupported field ${template}.${key}`);
        const bad = `!validate${guard(field.$ref)}(body.${key})`;
        checks.push(
          schema.required.includes(key) || (o.requiresRevision && key === "expectedRevision")
            ? bad
            : `(body.${key}!==undefined && ${bad})`,
        );
      }
      const targets = pathParameterNames(o.path).filter((name) => name === "resourceId" || name === "leaseId");
      for (const name of targets) checks.push(`body.payload.${name} !== ${name}`);
      checks.push("checkRules(body).length");
      bindings.push(
        "result.commandId === body.commandId",
        "result.originalSchemaId === body.schemaId",
        `result.operationName === ${JSON.stringify(o.operationId)}`,
      );
      if (o.resultSchemaId && o.scope === "project")
        bindings.push(
          `(result.resultingRef === undefined || result.resultingRef.schemaId === ${JSON.stringify(o.resultSchemaId)})`,
        );
    }
    const name = methodName(o);
    const url = path.includes("$") ? `\`${path}\`` : JSON.stringify(path);
    if (o.stepUp === "optional") checks.push('call?.stepUp !== undefined && body.payload.decision !== "approve"');
    if (o.stepUp === "required") checks.push("call?.stepUp === undefined");
    params.push(
      o.stepUp === "optional" ? "call?:ApprovalDecisionOptions" : o.stepUp ? "call:StepUpOptions" : "call?:CallOptions",
    );
    const flags = [
      `operation:${JSON.stringify(o.operationId)}`,
      `schemaId:${JSON.stringify(o.outputSchemaId)}`,
      ...(o.stepUp ? ["stepUp:call?.stepUp"] : []),
      ...(o.operationId === "GetEntryEvidence" ? ["attachment:true"] : []),
      ...(o.noStore ? ["noStore:true"] : []),
    ];
    const matches = bindings.length ? `result=>${bindings.join("&&")}` : "undefined";
    return `async ${name}(${params.join(",")}) {
      ${checks.length ? `if(${checks.join("||")}) throw new TypeError("Invalid request");` : ""}
      ${setup}
      return request(${url},"${o.method}",${o.status},validate${output},call,${matches},${hasBody ? "body" : "undefined"},{${flags.join(",")}});
    }`;
  });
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
  import {type ApprovalDecisionOptions,type CallOptions,type ClientOptions,type StepUpOptions,poll,segment,transport} from "../src/http.ts";

  export function createClient(options:ClientOptions){
    const {projectId,signal:clientSignal}=options;
    const {request${rows.some((o) => o.binaryUpload) ? ",uploadEnrollmentSecret" : ""}}=transport(options);
    const operations={${methods.join(",\n")}};
    function awaitDisposition(commandId:string, call?:CallOptions){
      return projectId===undefined
        ? poll(signal=>operations.getMachineCommand(commandId,{signal}),clientSignal,call)
        : poll(signal=>operations.getCommand(commandId,{signal}),clientSignal,call);
    }
    return {...operations,awaitDisposition};
  }`;
}
