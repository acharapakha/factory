import * as req0__ns from "ajv/dist/runtime/ucs2length.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "../../src/formats.ts";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateSettingsPatch = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatch:1",
  title: "SettingsPatch",
  description:
    "A change to settings at any layer: each key optional, null unsets it at that layer. On the wire a patch is always one layer's: SettingsPatchFor<L>.",
  type: "object",
  additionalProperties: false,
  properties: {
    "project.skills.follow": { type: ["string", "null"], enum: ["promoted", "pinned", null] },
    "project.skills.source": { oneOf: [{ $ref: "urn:factory:common:Id:1" }, { type: "null" }] },
    "runtime.resolve_at": { type: ["string", "null"], enum: ["stage", "session", null] },
    "project.work_types.{id}.pack_version": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["string", "null"],
          pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$",
        },
      },
      additionalProperties: false,
    },
    "pack.work_type.{id}.migrate_in_flight": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["string", "null"],
          enum: ["never", "eligible_boundary", null],
        },
      },
      additionalProperties: false,
    },
    "promotion.strategy.{kind}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["string", "null"],
          enum: ["all_at_once", "canary", null],
        },
      },
      additionalProperties: false,
    },
    "machine.release.channel": { type: ["string", "null"], enum: ["stable", "candidate", null] },
    "project.release.allow_canary": { type: ["boolean", "null"] },
    "user.release.canary_scope": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["work_types", "share", "soak_runs", "reversible_only"],
      properties: {
        work_types: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
        share: { type: "number", minimum: 0, maximum: 1 },
        soak_runs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        reversible_only: { type: "boolean" },
      },
    },
    "user.release.promote_after": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["exposed_items", "max_failures", "required_capabilities_exercised"],
      properties: {
        exposed_items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        max_failures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        required_capabilities_exercised: { type: "boolean" },
      },
    },
    "user.release.rollback_on": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["same_signature_occurrences"],
      properties: { same_signature_occurrences: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
    },
    "user.release.auto_rollback": { type: ["boolean", "null"] },
    "user.release.max_live_builds": { type: ["integer", "null"], minimum: 1, maximum: 2 },
    "user.evals.schedule": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["nightly", "on_candidate_change"],
      properties: { nightly: { type: "boolean" }, on_candidate_change: { type: "boolean" } },
    },
    "providers.cli_update_cadence": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "contracts.supported_majors": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.max_sessions": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.claude": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.codex": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.agy": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "machine.concurrency.communicator_reserve": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "user.parallelism.global_max": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "project.parallelism.max_sessions": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "project.parallelism.per_item": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "leases.max_wait_hold": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "items.max_lineage_depth": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "work_type.{id}.loop_caps.{edge}": {
      type: "object",
      "x-factory-map": {
        key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
      },
      additionalProperties: false,
    },
    "limits.max_transitions": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "poc.box_action": { type: ["string", "null"], enum: ["checkin", "stop", "warn", null] },
    "poc.time_box": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "bug.needs_info.auto_close_after": { type: ["string", "null"], pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
    "intake.self_improvement.enabled": { type: ["boolean", "null"] },
    "project.intake.untrusted_comments": { type: ["string", "null"], enum: ["quote_as_data", "ignore", null] },
    "project.missing_credential.route": { type: ["string", "null"], enum: ["human_step", "request_credential", null] },
    "project.release.on_partial": { type: ["string", "null"], enum: ["complete_forward", "compensate", null] },
    "project.incident.auto_rollback": { type: ["boolean", "null"] },
    "run.turns_per_history": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "run.idle_sandbox_ttl": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "run.max_recoveries": { type: ["integer", "null"], minimum: 0, maximum: 9007199254740991 },
    "run.on_backbone_unavailable": { type: ["string", "null"], enum: ["continue_turn", "pause_turn", null] },
    "item.history_soft_limit": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "pack.runs.resume_policy": { type: ["string", "null"], enum: ["resume_same_session", "fresh_from_ledger", null] },
    "channel.delivery": { type: ["string", "null"], enum: ["turn_boundary", null] },
    redirect_on_dead_addressee: { type: ["string", "null"], enum: ["role", "hold", "bounce", null] },
    "channel.ask_deadline": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "channel.spawn_on_ask": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "project.channel.steer_from_roles": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "project.steer.verify": { type: ["string", "null"], enum: ["off", "on", null] },
    "project.steer.on_violation": { type: ["string", "null"], enum: ["pause_and_ask", "urgent_stop", null] },
    "user.attach.default_mode": { type: ["string", "null"], enum: ["read_only", "interactive", null] },
    "project.attach.interactive_allowed": { type: ["boolean", "null"] },
    "machine.attach.transport": { type: ["string", "null"], enum: ["local", "ssh_tailscale", null] },
    "user.communication.steer_confirm": { type: ["string", "null"], enum: ["always", "if_ambiguous", null] },
    "communicator.live_checkin": { type: ["string", "null"], enum: ["on", "off", null] },
    "spend.warn_thresholds": { type: ["array", "null"], items: { type: "number", minimum: 0 } },
    "spend.hard_cap": {
      oneOf: [
        {
          type: "object",
          oneOf: [
            {
              type: "object",
              additionalProperties: false,
              required: ["variant"],
              properties: { variant: { const: "off" } },
            },
            {
              type: "object",
              additionalProperties: false,
              required: ["variant", "limit"],
              properties: { variant: { const: "money" }, limit: { $ref: "urn:factory:common:Money:1" } },
            },
            {
              type: "object",
              additionalProperties: false,
              required: ["variant", "limit"],
              properties: {
                variant: { const: "tokens" },
                limit: { type: "integer", minimum: 1, maximum: 9007199254740991 },
              },
            },
          ],
          discriminator: { propertyName: "variant" },
        },
        { type: "null" },
      ],
    },
    "session.skills": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "session.tools": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    "check_in.triggers": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["every_turns", "every_minutes", "same_failure_repeats", "spend_fraction"],
      properties: {
        every_turns: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        every_minutes: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        same_failure_repeats: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        spend_fraction: { type: "number", minimum: 0 },
      },
    },
    "human_step.remind_schedule": { oneOf: [{ $ref: "urn:factory:human-desk:RemindSchedule:1" }, { type: "null" }] },
    "machine.providers.claude.cli_version": {
      type: ["string", "null"],
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.codex.cli_version": {
      type: ["string", "null"],
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.agy.cli_version": {
      type: ["string", "null"],
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.claude.self_test": { type: ["string", "null"], enum: ["on_start", "on_version_change", null] },
    "machine.providers.codex.self_test": { type: ["string", "null"], enum: ["on_start", "on_version_change", null] },
    "machine.providers.agy.self_test": { type: ["string", "null"], enum: ["on_start", "on_version_change", null] },
    "machine.providers.claude": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.providers.codex": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.providers.agy": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.capabilities": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "user.model_profiles.{id}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["object", "null"],
          additionalProperties: false,
          required: ["provider", "model", "effort", "modelClass"],
          properties: {
            provider: { type: "string", enum: ["claude", "codex", "agy"] },
            model: { type: "string", minLength: 1 },
            effort: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            modelClass: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          },
        },
      },
      additionalProperties: false,
    },
    "project.bindings.{role}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["object", "null"],
          additionalProperties: false,
          required: ["chain"],
          properties: {
            chain: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
            distinct_provider_from: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          },
        },
      },
      additionalProperties: false,
    },
    "project.bindings.removal_mode": { type: ["string", "null"], enum: ["drain", "stop_now", null] },
    "failover.wait_under": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "failover.on_exhausted": { type: ["string", "null"], enum: ["wait", "ask", null] },
    "project.placement": {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        prefer: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        require: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    "policy.preset": { type: ["string", "null"], enum: ["observe", "restricted", "supervised", "standard", null] },
    "policy.hard_deny": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "policy.protected_paths": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", minLength: 1 },
    },
    "policy.approval.action_ttl": {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["t2", "t3"],
      properties: { t2: { $ref: "urn:factory:common:Duration:1" }, t3: { $ref: "urn:factory:common:Duration:1" } },
    },
    "policy.cache_max_age": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "policy.approval.t2_quorum_allowed": { type: ["boolean", "null"] },
    "approvals.approver": { type: ["string", "null"], enum: ["owner", "delegated_role", null] },
    "approvals.structured_facts_model": { type: ["string", "null"], enum: ["off", "local", null] },
    "project.ship_gate.policy": { type: ["string", "null"], enum: ["always_ask", "two_way_auto", null] },
    "project.boundary": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "project.trust.sources": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "taint.pinned_dependencies": { type: ["string", "null"], enum: ["untrusted", "trusted", null] },
    "ci.tainted_mode": { type: ["string", "null"], enum: ["deny", "after_approval", "restricted_runner", null] },
    "project.ci.runners": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "research.sensitive_web": {
      type: ["string", "null"],
      enum: ["deny", "release", "trusted_origins", "deterministic_release", null],
    },
    "research.release.max_bytes": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "research.trusted_origins": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
    },
    "policy.research.mode": { type: ["string", "null"], enum: ["code_only", "code_first", "web_only", null] },
    "secrets.on_detect": { type: ["string", "null"], enum: ["quarantine", null] },
    "project.knowledge.shared_scopes": {
      type: ["array", "null"],
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "temporal.namespace_mode": { type: ["string", "null"], enum: ["per_project", "shared", null] },
    "evidence.commit_timeout": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "evidence.journal.max_bytes": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "evidence.journal.ingest_interval": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "reconcile.interval": { oneOf: [{ $ref: "urn:factory:common:ScheduleDuration:1" }, { type: "null" }] },
    "recovery.boot_deadline": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "outbox.relay_interval": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "outbox.stale_after": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "outbox.retention": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "retention.transcripts": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "retention.summaries": { type: ["string", "null"], pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
    "observability.capture_content": { type: ["boolean", "null"] },
    "observability.trace_retention": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "usage.quota.stale_after": { oneOf: [{ $ref: "urn:factory:common:Duration:1" }, { type: "null" }] },
    "ledger.chain": { type: ["string", "null"], enum: ["off", "on", null] },
    "artifacts.root": { type: ["string", "null"], minLength: 1 },
    "decide.local.endpoint": { type: ["string", "null"], pattern: "^https?://[^\\s]+$" },
    "decide.local.model": { type: ["string", "null"], minLength: 1 },
    "decide.chains.{kind}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["array", "null"],
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
      additionalProperties: false,
    },
    "decide.thresholds.{kind}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          type: ["number", "null"],
          minimum: 0,
          maximum: 1,
        },
      },
      additionalProperties: false,
    },
    "decide.ship_gate.quorum_voters": { type: ["integer", "null"], minimum: 1, maximum: 9007199254740991 },
    "auth.allow_token_in_sandbox.claude": { type: ["boolean", "null"] },
    "auth.allow_token_in_sandbox.codex": { type: ["boolean", "null"] },
    "auth.allow_token_in_sandbox.agy": { type: ["boolean", "null"] },
    "decide.hosted.enabled": { type: ["boolean", "null"] },
    "policy.widen.{ruleId}": {
      type: "object",
      "x-factory-map": { key: "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" },
      patternProperties: {
        "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$": {
          oneOf: [{ $ref: "urn:factory:settings:PolicyWidenDelta:1" }, { type: "null" }],
        },
      },
      additionalProperties: false,
    },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Duration:1",
  title: "Duration",
  description:
    "A duration in the compact settings form: a whole number and its unit (ms, s, m, h, d, mo). Wire fields that hold a duration otherwise use integer milliseconds in a field named ...Ms.",
  type: "string",
  pattern: "^[0-9]+(ms|s|m|h|d|mo)$",
};
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ScheduleDuration:1",
  title: "ScheduleDuration",
  description:
    "A compact settings duration of at least 1 second (1000ms) and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1000, MAX_SAFE_INTEGER].",
  type: "string",
  pattern:
    "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
};
const func1 = Object.prototype.hasOwnProperty;
const func2 = req0.default;
const func0 = req1.default;
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern5 = new RegExp("^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$", "u");
const pattern7 = new RegExp("^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$", "u");
const pattern12 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern13 = new RegExp("^[0-9]+(ms|s|m|h|d|mo)$", "u");
const pattern15 = new RegExp(
  "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
  "u",
);
const pattern18 = new RegExp("^(off|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern23 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
const pattern25 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern27 = new RegExp("^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$", "u");
const pattern52 = new RegExp("^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$", "u");
const pattern26 = new RegExp(
  "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
  "u",
);
const pattern62 = new RegExp("^(forever|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern65 = new RegExp("^https?://[^\\s]+$", "u");
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RemindSchedule:1",
  title: "RemindSchedule",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Reminder schedule for a human step: 1 to 16 intervals of at least 1 second each, matching the bounds of OpenStepResult.remindAfterMs.",
  type: "array",
  minItems: 1,
  maxItems: 16,
  items: { $ref: "urn:factory:common:ScheduleDuration:1" },
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RemindSchedule:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate21.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (Array.isArray(data)) {
    if (data.length > 16) {
      const err0 = {
        instancePath,
        schemaPath: "#/maxItems",
        keyword: "maxItems",
        params: { limit: 16 },
        message: "must NOT have more than 16 items",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.length < 1) {
      const err1 = {
        instancePath,
        schemaPath: "#/minItems",
        keyword: "minItems",
        params: { limit: 1 },
        message: "must NOT have fewer than 1 items",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    const len0 = data.length;
    for (let i0 = 0; i0 < len0; i0++) {
      let data0 = data[i0];
      if (typeof data0 === "string") {
        if (!pattern26.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
            },
            message:
              'must match pattern "' +
              "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
      } else {
        const err3 = {
          instancePath: instancePath + "/" + i0,
          schemaPath: "urn:factory:common:ScheduleDuration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
  } else {
    const err4 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "array" },
      message: "must be array",
    };
    if (vErrors === null) {
      vErrors = [err4];
    } else {
      vErrors.push(err4);
    }
    errors++;
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
const schema61 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:PolicyWidenDelta:1",
  title: "PolicyWidenDelta",
  description:
    "An explicit project widening of one policy key relative to the pack preset baseline; never above a stricter user value.",
  type: "object",
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.preset" },
        fromBaseline: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
        toValue: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.approval.t2_quorum_allowed" },
        fromBaseline: { type: "boolean" },
        toValue: { type: "boolean" },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "approvals.approver" },
        fromBaseline: { type: "string", enum: ["owner", "delegated_role"] },
        toValue: { type: "string", enum: ["owner", "delegated_role"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.ship_gate.policy" },
        fromBaseline: { type: "string", enum: ["always_ask", "two_way_auto"] },
        toValue: { type: "string", enum: ["always_ask", "two_way_auto"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.boundary" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.trust.sources" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "taint.pinned_dependencies" },
        fromBaseline: { type: "string", enum: ["untrusted", "trusted"] },
        toValue: { type: "string", enum: ["untrusted", "trusted"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "ci.tainted_mode" },
        fromBaseline: { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
        toValue: { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.ci.runners" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.sensitive_web" },
        fromBaseline: { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
        toValue: { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.release.max_bytes" },
        fromBaseline: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        toValue: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.trusted_origins" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.research.mode" },
        fromBaseline: { type: "string", enum: ["code_only", "code_first", "web_only"] },
        toValue: { type: "string", enum: ["code_only", "code_first", "web_only"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.knowledge.shared_scopes" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
  discriminator: { propertyName: "targetKey" },
};
const schema63 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern74 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req2["date-time"];
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:PolicyWidenDelta:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate23.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.targetKey;
    if (typeof tag0 == "string") {
      if (tag0 === "policy.preset") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err0 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "widen" ||
                key0 === "targetKey" ||
                key0 === "fromBaseline" ||
                key0 === "toValue" ||
                key0 === "reason" ||
                key0 === "citationRef" ||
                key0 === "expiresAt"
              )
            ) {
              const err6 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err7 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/0/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("policy.preset" !== data.targetKey) {
              const err8 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/0/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.preset" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data2 = data.fromBaseline;
            if (typeof data2 !== "string") {
              const err9 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/0/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            if (!(data2 === "observe" || data2 === "restricted" || data2 === "supervised" || data2 === "standard")) {
              const err10 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/0/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[0].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data3 = data.toValue;
            if (typeof data3 !== "string") {
              const err11 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/0/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
            if (!(data3 === "observe" || data3 === "restricted" || data3 === "supervised" || data3 === "standard")) {
              const err12 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/0/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[0].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data4 = data.reason;
            if (typeof data4 === "string") {
              if (func2(data4) < 1) {
                const err13 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/0/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
            } else {
              const err14 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/0/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err14];
              } else {
                vErrors.push(err14);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data5 = data.citationRef;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err15 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
            } else {
              const err16 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data6 = data.expiresAt;
            if (typeof data6 === "string") {
              if (!pattern74.test(data6)) {
                const err17 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (!formats0(data6)) {
                const err18 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
            } else {
              const err19 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
        } else {
          const err20 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "policy.approval.t2_quorum_allowed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err23 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err24 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err24];
            } else {
              vErrors.push(err24);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err25 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err25];
            } else {
              vErrors.push(err25);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "widen" ||
                key1 === "targetKey" ||
                key1 === "fromBaseline" ||
                key1 === "toValue" ||
                key1 === "reason" ||
                key1 === "citationRef" ||
                key1 === "expiresAt"
              )
            ) {
              const err27 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err28 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/1/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("policy.approval.t2_quorum_allowed" !== data.targetKey) {
              const err29 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/1/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.approval.t2_quorum_allowed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            if (typeof data.fromBaseline !== "boolean") {
              const err30 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/1/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            if (typeof data.toValue !== "boolean") {
              const err31 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/1/properties/toValue/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data11 = data.reason;
            if (typeof data11 === "string") {
              if (func2(data11) < 1) {
                const err32 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/1/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
            } else {
              const err33 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data12 = data.citationRef;
            if (typeof data12 === "string") {
              if (!pattern4.test(data12)) {
                const err34 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
            } else {
              const err35 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data13 = data.expiresAt;
            if (typeof data13 === "string") {
              if (!pattern74.test(data13)) {
                const err36 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              if (!formats0(data13)) {
                const err37 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err37];
                } else {
                  vErrors.push(err37);
                }
                errors++;
              }
            } else {
              const err38 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
          }
        } else {
          const err39 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err39];
          } else {
            vErrors.push(err39);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "approvals.approver") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err41 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err42 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err42];
            } else {
              vErrors.push(err42);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err43 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err44 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err44];
            } else {
              vErrors.push(err44);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err45 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(
                key2 === "widen" ||
                key2 === "targetKey" ||
                key2 === "fromBaseline" ||
                key2 === "toValue" ||
                key2 === "reason" ||
                key2 === "citationRef" ||
                key2 === "expiresAt"
              )
            ) {
              const err46 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err47 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/2/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("approvals.approver" !== data.targetKey) {
              const err48 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/2/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "approvals.approver" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err48];
              } else {
                vErrors.push(err48);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data16 = data.fromBaseline;
            if (typeof data16 !== "string") {
              const err49 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/2/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            if (!(data16 === "owner" || data16 === "delegated_role")) {
              const err50 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/2/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[2].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data17 = data.toValue;
            if (typeof data17 !== "string") {
              const err51 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/2/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            if (!(data17 === "owner" || data17 === "delegated_role")) {
              const err52 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/2/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[2].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data18 = data.reason;
            if (typeof data18 === "string") {
              if (func2(data18) < 1) {
                const err53 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/2/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err53];
                } else {
                  vErrors.push(err53);
                }
                errors++;
              }
            } else {
              const err54 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/2/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err54];
              } else {
                vErrors.push(err54);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data19 = data.citationRef;
            if (typeof data19 === "string") {
              if (!pattern4.test(data19)) {
                const err55 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err55];
                } else {
                  vErrors.push(err55);
                }
                errors++;
              }
            } else {
              const err56 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err56];
              } else {
                vErrors.push(err56);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data20 = data.expiresAt;
            if (typeof data20 === "string") {
              if (!pattern74.test(data20)) {
                const err57 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
              }
              if (!formats0(data20)) {
                const err58 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err58];
                } else {
                  vErrors.push(err58);
                }
                errors++;
              }
            } else {
              const err59 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
          }
        } else {
          const err60 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err60];
          } else {
            vErrors.push(err60);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.ship_gate.policy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err61 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err62 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err62];
            } else {
              vErrors.push(err62);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err63 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err63];
            } else {
              vErrors.push(err63);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err64 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err64];
            } else {
              vErrors.push(err64);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err65 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err65];
            } else {
              vErrors.push(err65);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err66 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "widen" ||
                key3 === "targetKey" ||
                key3 === "fromBaseline" ||
                key3 === "toValue" ||
                key3 === "reason" ||
                key3 === "citationRef" ||
                key3 === "expiresAt"
              )
            ) {
              const err67 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err68 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/3/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.ship_gate.policy" !== data.targetKey) {
              const err69 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/3/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.ship_gate.policy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err69];
              } else {
                vErrors.push(err69);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data23 = data.fromBaseline;
            if (typeof data23 !== "string") {
              const err70 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/3/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err70];
              } else {
                vErrors.push(err70);
              }
              errors++;
            }
            if (!(data23 === "always_ask" || data23 === "two_way_auto")) {
              const err71 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/3/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[3].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err71];
              } else {
                vErrors.push(err71);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data24 = data.toValue;
            if (typeof data24 !== "string") {
              const err72 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/3/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err72];
              } else {
                vErrors.push(err72);
              }
              errors++;
            }
            if (!(data24 === "always_ask" || data24 === "two_way_auto")) {
              const err73 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/3/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[3].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err73];
              } else {
                vErrors.push(err73);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data25 = data.reason;
            if (typeof data25 === "string") {
              if (func2(data25) < 1) {
                const err74 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/3/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err74];
                } else {
                  vErrors.push(err74);
                }
                errors++;
              }
            } else {
              const err75 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/3/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err75];
              } else {
                vErrors.push(err75);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data26 = data.citationRef;
            if (typeof data26 === "string") {
              if (!pattern4.test(data26)) {
                const err76 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err76];
                } else {
                  vErrors.push(err76);
                }
                errors++;
              }
            } else {
              const err77 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err77];
              } else {
                vErrors.push(err77);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data27 = data.expiresAt;
            if (typeof data27 === "string") {
              if (!pattern74.test(data27)) {
                const err78 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err78];
                } else {
                  vErrors.push(err78);
                }
                errors++;
              }
              if (!formats0(data27)) {
                const err79 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err79];
                } else {
                  vErrors.push(err79);
                }
                errors++;
              }
            } else {
              const err80 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err80];
              } else {
                vErrors.push(err80);
              }
              errors++;
            }
          }
        } else {
          const err81 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err81];
          } else {
            vErrors.push(err81);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.boundary") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err82 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err82];
            } else {
              vErrors.push(err82);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err83 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err83];
            } else {
              vErrors.push(err83);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err84 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err84];
            } else {
              vErrors.push(err84);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err85 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err85];
            } else {
              vErrors.push(err85);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err86 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err86];
            } else {
              vErrors.push(err86);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err87 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err87];
            } else {
              vErrors.push(err87);
            }
            errors++;
          }
          for (const key4 in data) {
            if (
              !(
                key4 === "widen" ||
                key4 === "targetKey" ||
                key4 === "fromBaseline" ||
                key4 === "toValue" ||
                key4 === "reason" ||
                key4 === "citationRef" ||
                key4 === "expiresAt"
              )
            ) {
              const err88 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err88];
              } else {
                vErrors.push(err88);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err89 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/4/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err89];
              } else {
                vErrors.push(err89);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.boundary" !== data.targetKey) {
              const err90 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/4/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.boundary" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err90];
              } else {
                vErrors.push(err90);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data30 = data.fromBaseline;
            if (Array.isArray(data30)) {
              const len0 = data30.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data31 = data30[i0];
                if (typeof data31 === "string") {
                  if (!pattern4.test(data31)) {
                    const err91 = {
                      instancePath: instancePath + "/fromBaseline/" + i0,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err91];
                    } else {
                      vErrors.push(err91);
                    }
                    errors++;
                  }
                } else {
                  const err92 = {
                    instancePath: instancePath + "/fromBaseline/" + i0,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err92];
                  } else {
                    vErrors.push(err92);
                  }
                  errors++;
                }
              }
              let i1 = data30.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data30[i1], data30[j0])) {
                      const err93 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/4/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i1, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err93];
                      } else {
                        vErrors.push(err93);
                      }
                      errors++;
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err94 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/4/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err94];
              } else {
                vErrors.push(err94);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data32 = data.toValue;
            if (Array.isArray(data32)) {
              const len1 = data32.length;
              for (let i2 = 0; i2 < len1; i2++) {
                let data33 = data32[i2];
                if (typeof data33 === "string") {
                  if (!pattern4.test(data33)) {
                    const err95 = {
                      instancePath: instancePath + "/toValue/" + i2,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err95];
                    } else {
                      vErrors.push(err95);
                    }
                    errors++;
                  }
                } else {
                  const err96 = {
                    instancePath: instancePath + "/toValue/" + i2,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err96];
                  } else {
                    vErrors.push(err96);
                  }
                  errors++;
                }
              }
              let i3 = data32.length;
              let j1;
              if (i3 > 1) {
                outer1: for (; i3--; ) {
                  for (j1 = i3; j1--; ) {
                    if (func0(data32[i3], data32[j1])) {
                      const err97 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/4/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i3, j: j1 },
                        message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err97];
                      } else {
                        vErrors.push(err97);
                      }
                      errors++;
                      break outer1;
                    }
                  }
                }
              }
            } else {
              const err98 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/4/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err98];
              } else {
                vErrors.push(err98);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data34 = data.reason;
            if (typeof data34 === "string") {
              if (func2(data34) < 1) {
                const err99 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/4/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err99];
                } else {
                  vErrors.push(err99);
                }
                errors++;
              }
            } else {
              const err100 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/4/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err100];
              } else {
                vErrors.push(err100);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data35 = data.citationRef;
            if (typeof data35 === "string") {
              if (!pattern4.test(data35)) {
                const err101 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err101];
                } else {
                  vErrors.push(err101);
                }
                errors++;
              }
            } else {
              const err102 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err102];
              } else {
                vErrors.push(err102);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data36 = data.expiresAt;
            if (typeof data36 === "string") {
              if (!pattern74.test(data36)) {
                const err103 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err103];
                } else {
                  vErrors.push(err103);
                }
                errors++;
              }
              if (!formats0(data36)) {
                const err104 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err104];
                } else {
                  vErrors.push(err104);
                }
                errors++;
              }
            } else {
              const err105 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err105];
              } else {
                vErrors.push(err105);
              }
              errors++;
            }
          }
        } else {
          const err106 = {
            instancePath,
            schemaPath: "#/oneOf/4/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err106];
          } else {
            vErrors.push(err106);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.trust.sources") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err107 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err107];
            } else {
              vErrors.push(err107);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err108 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err108];
            } else {
              vErrors.push(err108);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err109 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err109];
            } else {
              vErrors.push(err109);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err110 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err110];
            } else {
              vErrors.push(err110);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err111 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err111];
            } else {
              vErrors.push(err111);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err112 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err112];
            } else {
              vErrors.push(err112);
            }
            errors++;
          }
          for (const key5 in data) {
            if (
              !(
                key5 === "widen" ||
                key5 === "targetKey" ||
                key5 === "fromBaseline" ||
                key5 === "toValue" ||
                key5 === "reason" ||
                key5 === "citationRef" ||
                key5 === "expiresAt"
              )
            ) {
              const err113 = {
                instancePath,
                schemaPath: "#/oneOf/5/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err113];
              } else {
                vErrors.push(err113);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err114 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/5/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err114];
              } else {
                vErrors.push(err114);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.trust.sources" !== data.targetKey) {
              const err115 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/5/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.trust.sources" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err115];
              } else {
                vErrors.push(err115);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data39 = data.fromBaseline;
            if (Array.isArray(data39)) {
              const len2 = data39.length;
              for (let i4 = 0; i4 < len2; i4++) {
                let data40 = data39[i4];
                if (typeof data40 === "string") {
                  if (!pattern4.test(data40)) {
                    const err116 = {
                      instancePath: instancePath + "/fromBaseline/" + i4,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err116];
                    } else {
                      vErrors.push(err116);
                    }
                    errors++;
                  }
                } else {
                  const err117 = {
                    instancePath: instancePath + "/fromBaseline/" + i4,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err117];
                  } else {
                    vErrors.push(err117);
                  }
                  errors++;
                }
              }
              let i5 = data39.length;
              let j2;
              if (i5 > 1) {
                outer2: for (; i5--; ) {
                  for (j2 = i5; j2--; ) {
                    if (func0(data39[i5], data39[j2])) {
                      const err118 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/5/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i5, j: j2 },
                        message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err118];
                      } else {
                        vErrors.push(err118);
                      }
                      errors++;
                      break outer2;
                    }
                  }
                }
              }
            } else {
              const err119 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/5/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err119];
              } else {
                vErrors.push(err119);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data41 = data.toValue;
            if (Array.isArray(data41)) {
              const len3 = data41.length;
              for (let i6 = 0; i6 < len3; i6++) {
                let data42 = data41[i6];
                if (typeof data42 === "string") {
                  if (!pattern4.test(data42)) {
                    const err120 = {
                      instancePath: instancePath + "/toValue/" + i6,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err120];
                    } else {
                      vErrors.push(err120);
                    }
                    errors++;
                  }
                } else {
                  const err121 = {
                    instancePath: instancePath + "/toValue/" + i6,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err121];
                  } else {
                    vErrors.push(err121);
                  }
                  errors++;
                }
              }
              let i7 = data41.length;
              let j3;
              if (i7 > 1) {
                outer3: for (; i7--; ) {
                  for (j3 = i7; j3--; ) {
                    if (func0(data41[i7], data41[j3])) {
                      const err122 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/5/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i7, j: j3 },
                        message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err122];
                      } else {
                        vErrors.push(err122);
                      }
                      errors++;
                      break outer3;
                    }
                  }
                }
              }
            } else {
              const err123 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/5/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err123];
              } else {
                vErrors.push(err123);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data43 = data.reason;
            if (typeof data43 === "string") {
              if (func2(data43) < 1) {
                const err124 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/5/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err124];
                } else {
                  vErrors.push(err124);
                }
                errors++;
              }
            } else {
              const err125 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/5/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err125];
              } else {
                vErrors.push(err125);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data44 = data.citationRef;
            if (typeof data44 === "string") {
              if (!pattern4.test(data44)) {
                const err126 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err126];
                } else {
                  vErrors.push(err126);
                }
                errors++;
              }
            } else {
              const err127 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err127];
              } else {
                vErrors.push(err127);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data45 = data.expiresAt;
            if (typeof data45 === "string") {
              if (!pattern74.test(data45)) {
                const err128 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err128];
                } else {
                  vErrors.push(err128);
                }
                errors++;
              }
              if (!formats0(data45)) {
                const err129 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err129];
                } else {
                  vErrors.push(err129);
                }
                errors++;
              }
            } else {
              const err130 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err130];
              } else {
                vErrors.push(err130);
              }
              errors++;
            }
          }
        } else {
          const err131 = {
            instancePath,
            schemaPath: "#/oneOf/5/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err131];
          } else {
            vErrors.push(err131);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "taint.pinned_dependencies") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err132 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err132];
            } else {
              vErrors.push(err132);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err133 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err133];
            } else {
              vErrors.push(err133);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err134 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err134];
            } else {
              vErrors.push(err134);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err135 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err135];
            } else {
              vErrors.push(err135);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err136 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err136];
            } else {
              vErrors.push(err136);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err137 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err137];
            } else {
              vErrors.push(err137);
            }
            errors++;
          }
          for (const key6 in data) {
            if (
              !(
                key6 === "widen" ||
                key6 === "targetKey" ||
                key6 === "fromBaseline" ||
                key6 === "toValue" ||
                key6 === "reason" ||
                key6 === "citationRef" ||
                key6 === "expiresAt"
              )
            ) {
              const err138 = {
                instancePath,
                schemaPath: "#/oneOf/6/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key6 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err138];
              } else {
                vErrors.push(err138);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err139 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/6/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err139];
              } else {
                vErrors.push(err139);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("taint.pinned_dependencies" !== data.targetKey) {
              const err140 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/6/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "taint.pinned_dependencies" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err140];
              } else {
                vErrors.push(err140);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data48 = data.fromBaseline;
            if (typeof data48 !== "string") {
              const err141 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/6/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err141];
              } else {
                vErrors.push(err141);
              }
              errors++;
            }
            if (!(data48 === "untrusted" || data48 === "trusted")) {
              const err142 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/6/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[6].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err142];
              } else {
                vErrors.push(err142);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data49 = data.toValue;
            if (typeof data49 !== "string") {
              const err143 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/6/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err143];
              } else {
                vErrors.push(err143);
              }
              errors++;
            }
            if (!(data49 === "untrusted" || data49 === "trusted")) {
              const err144 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/6/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[6].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err144];
              } else {
                vErrors.push(err144);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data50 = data.reason;
            if (typeof data50 === "string") {
              if (func2(data50) < 1) {
                const err145 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/6/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err145];
                } else {
                  vErrors.push(err145);
                }
                errors++;
              }
            } else {
              const err146 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/6/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err146];
              } else {
                vErrors.push(err146);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data51 = data.citationRef;
            if (typeof data51 === "string") {
              if (!pattern4.test(data51)) {
                const err147 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err147];
                } else {
                  vErrors.push(err147);
                }
                errors++;
              }
            } else {
              const err148 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err148];
              } else {
                vErrors.push(err148);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data52 = data.expiresAt;
            if (typeof data52 === "string") {
              if (!pattern74.test(data52)) {
                const err149 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err149];
                } else {
                  vErrors.push(err149);
                }
                errors++;
              }
              if (!formats0(data52)) {
                const err150 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err150];
                } else {
                  vErrors.push(err150);
                }
                errors++;
              }
            } else {
              const err151 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err151];
              } else {
                vErrors.push(err151);
              }
              errors++;
            }
          }
        } else {
          const err152 = {
            instancePath,
            schemaPath: "#/oneOf/6/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err152];
          } else {
            vErrors.push(err152);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "ci.tainted_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err153 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err153];
            } else {
              vErrors.push(err153);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err154 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err154];
            } else {
              vErrors.push(err154);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err155 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err155];
            } else {
              vErrors.push(err155);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err156 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err156];
            } else {
              vErrors.push(err156);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err157 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err157];
            } else {
              vErrors.push(err157);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err158 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err158];
            } else {
              vErrors.push(err158);
            }
            errors++;
          }
          for (const key7 in data) {
            if (
              !(
                key7 === "widen" ||
                key7 === "targetKey" ||
                key7 === "fromBaseline" ||
                key7 === "toValue" ||
                key7 === "reason" ||
                key7 === "citationRef" ||
                key7 === "expiresAt"
              )
            ) {
              const err159 = {
                instancePath,
                schemaPath: "#/oneOf/7/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key7 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err159];
              } else {
                vErrors.push(err159);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err160 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/7/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err160];
              } else {
                vErrors.push(err160);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("ci.tainted_mode" !== data.targetKey) {
              const err161 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/7/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "ci.tainted_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err161];
              } else {
                vErrors.push(err161);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data55 = data.fromBaseline;
            if (typeof data55 !== "string") {
              const err162 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/7/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err162];
              } else {
                vErrors.push(err162);
              }
              errors++;
            }
            if (!(data55 === "deny" || data55 === "after_approval" || data55 === "restricted_runner")) {
              const err163 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/7/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[7].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err163];
              } else {
                vErrors.push(err163);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data56 = data.toValue;
            if (typeof data56 !== "string") {
              const err164 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/7/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err164];
              } else {
                vErrors.push(err164);
              }
              errors++;
            }
            if (!(data56 === "deny" || data56 === "after_approval" || data56 === "restricted_runner")) {
              const err165 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/7/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[7].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err165];
              } else {
                vErrors.push(err165);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data57 = data.reason;
            if (typeof data57 === "string") {
              if (func2(data57) < 1) {
                const err166 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/7/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err166];
                } else {
                  vErrors.push(err166);
                }
                errors++;
              }
            } else {
              const err167 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/7/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err167];
              } else {
                vErrors.push(err167);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data58 = data.citationRef;
            if (typeof data58 === "string") {
              if (!pattern4.test(data58)) {
                const err168 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err168];
                } else {
                  vErrors.push(err168);
                }
                errors++;
              }
            } else {
              const err169 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err169];
              } else {
                vErrors.push(err169);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data59 = data.expiresAt;
            if (typeof data59 === "string") {
              if (!pattern74.test(data59)) {
                const err170 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err170];
                } else {
                  vErrors.push(err170);
                }
                errors++;
              }
              if (!formats0(data59)) {
                const err171 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err171];
                } else {
                  vErrors.push(err171);
                }
                errors++;
              }
            } else {
              const err172 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err172];
              } else {
                vErrors.push(err172);
              }
              errors++;
            }
          }
        } else {
          const err173 = {
            instancePath,
            schemaPath: "#/oneOf/7/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err173];
          } else {
            vErrors.push(err173);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.ci.runners") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err174 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err174];
            } else {
              vErrors.push(err174);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err175 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err175];
            } else {
              vErrors.push(err175);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err176 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err176];
            } else {
              vErrors.push(err176);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err177 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err177];
            } else {
              vErrors.push(err177);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err178 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err178];
            } else {
              vErrors.push(err178);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err179 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err179];
            } else {
              vErrors.push(err179);
            }
            errors++;
          }
          for (const key8 in data) {
            if (
              !(
                key8 === "widen" ||
                key8 === "targetKey" ||
                key8 === "fromBaseline" ||
                key8 === "toValue" ||
                key8 === "reason" ||
                key8 === "citationRef" ||
                key8 === "expiresAt"
              )
            ) {
              const err180 = {
                instancePath,
                schemaPath: "#/oneOf/8/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key8 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err180];
              } else {
                vErrors.push(err180);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err181 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/8/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err181];
              } else {
                vErrors.push(err181);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.ci.runners" !== data.targetKey) {
              const err182 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/8/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.ci.runners" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err182];
              } else {
                vErrors.push(err182);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data62 = data.fromBaseline;
            if (Array.isArray(data62)) {
              const len4 = data62.length;
              for (let i8 = 0; i8 < len4; i8++) {
                let data63 = data62[i8];
                if (typeof data63 === "string") {
                  if (!pattern4.test(data63)) {
                    const err183 = {
                      instancePath: instancePath + "/fromBaseline/" + i8,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err183];
                    } else {
                      vErrors.push(err183);
                    }
                    errors++;
                  }
                } else {
                  const err184 = {
                    instancePath: instancePath + "/fromBaseline/" + i8,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err184];
                  } else {
                    vErrors.push(err184);
                  }
                  errors++;
                }
              }
              let i9 = data62.length;
              let j4;
              if (i9 > 1) {
                outer4: for (; i9--; ) {
                  for (j4 = i9; j4--; ) {
                    if (func0(data62[i9], data62[j4])) {
                      const err185 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/8/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i9, j: j4 },
                        message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err185];
                      } else {
                        vErrors.push(err185);
                      }
                      errors++;
                      break outer4;
                    }
                  }
                }
              }
            } else {
              const err186 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/8/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err186];
              } else {
                vErrors.push(err186);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data64 = data.toValue;
            if (Array.isArray(data64)) {
              const len5 = data64.length;
              for (let i10 = 0; i10 < len5; i10++) {
                let data65 = data64[i10];
                if (typeof data65 === "string") {
                  if (!pattern4.test(data65)) {
                    const err187 = {
                      instancePath: instancePath + "/toValue/" + i10,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err187];
                    } else {
                      vErrors.push(err187);
                    }
                    errors++;
                  }
                } else {
                  const err188 = {
                    instancePath: instancePath + "/toValue/" + i10,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err188];
                  } else {
                    vErrors.push(err188);
                  }
                  errors++;
                }
              }
              let i11 = data64.length;
              let j5;
              if (i11 > 1) {
                outer5: for (; i11--; ) {
                  for (j5 = i11; j5--; ) {
                    if (func0(data64[i11], data64[j5])) {
                      const err189 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/8/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i11, j: j5 },
                        message: "must NOT have duplicate items (items ## " + j5 + " and " + i11 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err189];
                      } else {
                        vErrors.push(err189);
                      }
                      errors++;
                      break outer5;
                    }
                  }
                }
              }
            } else {
              const err190 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/8/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err190];
              } else {
                vErrors.push(err190);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data66 = data.reason;
            if (typeof data66 === "string") {
              if (func2(data66) < 1) {
                const err191 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/8/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err191];
                } else {
                  vErrors.push(err191);
                }
                errors++;
              }
            } else {
              const err192 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/8/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err192];
              } else {
                vErrors.push(err192);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data67 = data.citationRef;
            if (typeof data67 === "string") {
              if (!pattern4.test(data67)) {
                const err193 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err193];
                } else {
                  vErrors.push(err193);
                }
                errors++;
              }
            } else {
              const err194 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err194];
              } else {
                vErrors.push(err194);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data68 = data.expiresAt;
            if (typeof data68 === "string") {
              if (!pattern74.test(data68)) {
                const err195 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err195];
                } else {
                  vErrors.push(err195);
                }
                errors++;
              }
              if (!formats0(data68)) {
                const err196 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err196];
                } else {
                  vErrors.push(err196);
                }
                errors++;
              }
            } else {
              const err197 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err197];
              } else {
                vErrors.push(err197);
              }
              errors++;
            }
          }
        } else {
          const err198 = {
            instancePath,
            schemaPath: "#/oneOf/8/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err198];
          } else {
            vErrors.push(err198);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.sensitive_web") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err199 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err199];
            } else {
              vErrors.push(err199);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err200 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err200];
            } else {
              vErrors.push(err200);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err201 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err201];
            } else {
              vErrors.push(err201);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err202 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err202];
            } else {
              vErrors.push(err202);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err203 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err203];
            } else {
              vErrors.push(err203);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err204 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err204];
            } else {
              vErrors.push(err204);
            }
            errors++;
          }
          for (const key9 in data) {
            if (
              !(
                key9 === "widen" ||
                key9 === "targetKey" ||
                key9 === "fromBaseline" ||
                key9 === "toValue" ||
                key9 === "reason" ||
                key9 === "citationRef" ||
                key9 === "expiresAt"
              )
            ) {
              const err205 = {
                instancePath,
                schemaPath: "#/oneOf/9/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key9 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err205];
              } else {
                vErrors.push(err205);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err206 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/9/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err206];
              } else {
                vErrors.push(err206);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.sensitive_web" !== data.targetKey) {
              const err207 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/9/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.sensitive_web" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err207];
              } else {
                vErrors.push(err207);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data71 = data.fromBaseline;
            if (typeof data71 !== "string") {
              const err208 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/9/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err208];
              } else {
                vErrors.push(err208);
              }
              errors++;
            }
            if (
              !(
                data71 === "deny" ||
                data71 === "release" ||
                data71 === "trusted_origins" ||
                data71 === "deterministic_release"
              )
            ) {
              const err209 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/9/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[9].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err209];
              } else {
                vErrors.push(err209);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data72 = data.toValue;
            if (typeof data72 !== "string") {
              const err210 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/9/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err210];
              } else {
                vErrors.push(err210);
              }
              errors++;
            }
            if (
              !(
                data72 === "deny" ||
                data72 === "release" ||
                data72 === "trusted_origins" ||
                data72 === "deterministic_release"
              )
            ) {
              const err211 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/9/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[9].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err211];
              } else {
                vErrors.push(err211);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data73 = data.reason;
            if (typeof data73 === "string") {
              if (func2(data73) < 1) {
                const err212 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/9/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err212];
                } else {
                  vErrors.push(err212);
                }
                errors++;
              }
            } else {
              const err213 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/9/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err213];
              } else {
                vErrors.push(err213);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data74 = data.citationRef;
            if (typeof data74 === "string") {
              if (!pattern4.test(data74)) {
                const err214 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err214];
                } else {
                  vErrors.push(err214);
                }
                errors++;
              }
            } else {
              const err215 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err215];
              } else {
                vErrors.push(err215);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data75 = data.expiresAt;
            if (typeof data75 === "string") {
              if (!pattern74.test(data75)) {
                const err216 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err216];
                } else {
                  vErrors.push(err216);
                }
                errors++;
              }
              if (!formats0(data75)) {
                const err217 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err217];
                } else {
                  vErrors.push(err217);
                }
                errors++;
              }
            } else {
              const err218 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err218];
              } else {
                vErrors.push(err218);
              }
              errors++;
            }
          }
        } else {
          const err219 = {
            instancePath,
            schemaPath: "#/oneOf/9/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err219];
          } else {
            vErrors.push(err219);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.release.max_bytes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err220 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err220];
            } else {
              vErrors.push(err220);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err221 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err221];
            } else {
              vErrors.push(err221);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err222 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err222];
            } else {
              vErrors.push(err222);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err223 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err224 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err224];
            } else {
              vErrors.push(err224);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err225 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err225];
            } else {
              vErrors.push(err225);
            }
            errors++;
          }
          for (const key10 in data) {
            if (
              !(
                key10 === "widen" ||
                key10 === "targetKey" ||
                key10 === "fromBaseline" ||
                key10 === "toValue" ||
                key10 === "reason" ||
                key10 === "citationRef" ||
                key10 === "expiresAt"
              )
            ) {
              const err226 = {
                instancePath,
                schemaPath: "#/oneOf/10/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key10 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err226];
              } else {
                vErrors.push(err226);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err227 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/10/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err227];
              } else {
                vErrors.push(err227);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.release.max_bytes" !== data.targetKey) {
              const err228 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/10/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.release.max_bytes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err228];
              } else {
                vErrors.push(err228);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data78 = data.fromBaseline;
            if (!(typeof data78 == "number" && !(data78 % 1) && !isNaN(data78) && isFinite(data78))) {
              const err229 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/10/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err229];
              } else {
                vErrors.push(err229);
              }
              errors++;
            }
            if (typeof data78 == "number" && isFinite(data78)) {
              if (data78 > 9007199254740991 || isNaN(data78)) {
                const err230 = {
                  instancePath: instancePath + "/fromBaseline",
                  schemaPath: "#/oneOf/10/properties/fromBaseline/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err230];
                } else {
                  vErrors.push(err230);
                }
                errors++;
              }
              if (data78 < 1 || isNaN(data78)) {
                const err231 = {
                  instancePath: instancePath + "/fromBaseline",
                  schemaPath: "#/oneOf/10/properties/fromBaseline/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err231];
                } else {
                  vErrors.push(err231);
                }
                errors++;
              }
            }
          }
          if (data.toValue !== undefined) {
            let data79 = data.toValue;
            if (!(typeof data79 == "number" && !(data79 % 1) && !isNaN(data79) && isFinite(data79))) {
              const err232 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/10/properties/toValue/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err232];
              } else {
                vErrors.push(err232);
              }
              errors++;
            }
            if (typeof data79 == "number" && isFinite(data79)) {
              if (data79 > 9007199254740991 || isNaN(data79)) {
                const err233 = {
                  instancePath: instancePath + "/toValue",
                  schemaPath: "#/oneOf/10/properties/toValue/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err233];
                } else {
                  vErrors.push(err233);
                }
                errors++;
              }
              if (data79 < 1 || isNaN(data79)) {
                const err234 = {
                  instancePath: instancePath + "/toValue",
                  schemaPath: "#/oneOf/10/properties/toValue/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err234];
                } else {
                  vErrors.push(err234);
                }
                errors++;
              }
            }
          }
          if (data.reason !== undefined) {
            let data80 = data.reason;
            if (typeof data80 === "string") {
              if (func2(data80) < 1) {
                const err235 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/10/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err235];
                } else {
                  vErrors.push(err235);
                }
                errors++;
              }
            } else {
              const err236 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/10/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err236];
              } else {
                vErrors.push(err236);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data81 = data.citationRef;
            if (typeof data81 === "string") {
              if (!pattern4.test(data81)) {
                const err237 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err237];
                } else {
                  vErrors.push(err237);
                }
                errors++;
              }
            } else {
              const err238 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err238];
              } else {
                vErrors.push(err238);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data82 = data.expiresAt;
            if (typeof data82 === "string") {
              if (!pattern74.test(data82)) {
                const err239 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err239];
                } else {
                  vErrors.push(err239);
                }
                errors++;
              }
              if (!formats0(data82)) {
                const err240 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err240];
                } else {
                  vErrors.push(err240);
                }
                errors++;
              }
            } else {
              const err241 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err241];
              } else {
                vErrors.push(err241);
              }
              errors++;
            }
          }
        } else {
          const err242 = {
            instancePath,
            schemaPath: "#/oneOf/10/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err242];
          } else {
            vErrors.push(err242);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.trusted_origins") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err243 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err243];
            } else {
              vErrors.push(err243);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err244 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err244];
            } else {
              vErrors.push(err244);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err245 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err245];
            } else {
              vErrors.push(err245);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err246 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err246];
            } else {
              vErrors.push(err246);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err247 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err247];
            } else {
              vErrors.push(err247);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err248 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err248];
            } else {
              vErrors.push(err248);
            }
            errors++;
          }
          for (const key11 in data) {
            if (
              !(
                key11 === "widen" ||
                key11 === "targetKey" ||
                key11 === "fromBaseline" ||
                key11 === "toValue" ||
                key11 === "reason" ||
                key11 === "citationRef" ||
                key11 === "expiresAt"
              )
            ) {
              const err249 = {
                instancePath,
                schemaPath: "#/oneOf/11/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key11 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err249];
              } else {
                vErrors.push(err249);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err250 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/11/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err250];
              } else {
                vErrors.push(err250);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.trusted_origins" !== data.targetKey) {
              const err251 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/11/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.trusted_origins" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err251];
              } else {
                vErrors.push(err251);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data85 = data.fromBaseline;
            if (Array.isArray(data85)) {
              const len6 = data85.length;
              for (let i12 = 0; i12 < len6; i12++) {
                let data86 = data85[i12];
                if (typeof data86 === "string") {
                  if (!pattern52.test(data86)) {
                    const err252 = {
                      instancePath: instancePath + "/fromBaseline/" + i12,
                      schemaPath: "#/oneOf/11/properties/fromBaseline/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                      message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err252];
                    } else {
                      vErrors.push(err252);
                    }
                    errors++;
                  }
                } else {
                  const err253 = {
                    instancePath: instancePath + "/fromBaseline/" + i12,
                    schemaPath: "#/oneOf/11/properties/fromBaseline/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err253];
                  } else {
                    vErrors.push(err253);
                  }
                  errors++;
                }
              }
              let i13 = data85.length;
              let j6;
              if (i13 > 1) {
                const indices0 = {};
                for (; i13--; ) {
                  let item0 = data85[i13];
                  if (typeof item0 !== "string") {
                    continue;
                  }
                  if (typeof indices0[item0] == "number") {
                    j6 = indices0[item0];
                    const err254 = {
                      instancePath: instancePath + "/fromBaseline",
                      schemaPath: "#/oneOf/11/properties/fromBaseline/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i13, j: j6 },
                      message: "must NOT have duplicate items (items ## " + j6 + " and " + i13 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err254];
                    } else {
                      vErrors.push(err254);
                    }
                    errors++;
                    break;
                  }
                  indices0[item0] = i13;
                }
              }
            } else {
              const err255 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/11/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err255];
              } else {
                vErrors.push(err255);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data87 = data.toValue;
            if (Array.isArray(data87)) {
              const len7 = data87.length;
              for (let i14 = 0; i14 < len7; i14++) {
                let data88 = data87[i14];
                if (typeof data88 === "string") {
                  if (!pattern52.test(data88)) {
                    const err256 = {
                      instancePath: instancePath + "/toValue/" + i14,
                      schemaPath: "#/oneOf/11/properties/toValue/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                      message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err256];
                    } else {
                      vErrors.push(err256);
                    }
                    errors++;
                  }
                } else {
                  const err257 = {
                    instancePath: instancePath + "/toValue/" + i14,
                    schemaPath: "#/oneOf/11/properties/toValue/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err257];
                  } else {
                    vErrors.push(err257);
                  }
                  errors++;
                }
              }
              let i15 = data87.length;
              let j7;
              if (i15 > 1) {
                const indices1 = {};
                for (; i15--; ) {
                  let item1 = data87[i15];
                  if (typeof item1 !== "string") {
                    continue;
                  }
                  if (typeof indices1[item1] == "number") {
                    j7 = indices1[item1];
                    const err258 = {
                      instancePath: instancePath + "/toValue",
                      schemaPath: "#/oneOf/11/properties/toValue/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i15, j: j7 },
                      message: "must NOT have duplicate items (items ## " + j7 + " and " + i15 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err258];
                    } else {
                      vErrors.push(err258);
                    }
                    errors++;
                    break;
                  }
                  indices1[item1] = i15;
                }
              }
            } else {
              const err259 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/11/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err259];
              } else {
                vErrors.push(err259);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data89 = data.reason;
            if (typeof data89 === "string") {
              if (func2(data89) < 1) {
                const err260 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/11/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err260];
                } else {
                  vErrors.push(err260);
                }
                errors++;
              }
            } else {
              const err261 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/11/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err261];
              } else {
                vErrors.push(err261);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data90 = data.citationRef;
            if (typeof data90 === "string") {
              if (!pattern4.test(data90)) {
                const err262 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err262];
                } else {
                  vErrors.push(err262);
                }
                errors++;
              }
            } else {
              const err263 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err263];
              } else {
                vErrors.push(err263);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data91 = data.expiresAt;
            if (typeof data91 === "string") {
              if (!pattern74.test(data91)) {
                const err264 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err264];
                } else {
                  vErrors.push(err264);
                }
                errors++;
              }
              if (!formats0(data91)) {
                const err265 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err265];
                } else {
                  vErrors.push(err265);
                }
                errors++;
              }
            } else {
              const err266 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err266];
              } else {
                vErrors.push(err266);
              }
              errors++;
            }
          }
        } else {
          const err267 = {
            instancePath,
            schemaPath: "#/oneOf/11/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err267];
          } else {
            vErrors.push(err267);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "policy.research.mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err268 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err268];
            } else {
              vErrors.push(err268);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err269 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err269];
            } else {
              vErrors.push(err269);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err270 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err270];
            } else {
              vErrors.push(err270);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err271 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err271];
            } else {
              vErrors.push(err271);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err272 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err272];
            } else {
              vErrors.push(err272);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err273 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err273];
            } else {
              vErrors.push(err273);
            }
            errors++;
          }
          for (const key12 in data) {
            if (
              !(
                key12 === "widen" ||
                key12 === "targetKey" ||
                key12 === "fromBaseline" ||
                key12 === "toValue" ||
                key12 === "reason" ||
                key12 === "citationRef" ||
                key12 === "expiresAt"
              )
            ) {
              const err274 = {
                instancePath,
                schemaPath: "#/oneOf/12/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key12 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err274];
              } else {
                vErrors.push(err274);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err275 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/12/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err275];
              } else {
                vErrors.push(err275);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("policy.research.mode" !== data.targetKey) {
              const err276 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/12/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.research.mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err276];
              } else {
                vErrors.push(err276);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data94 = data.fromBaseline;
            if (typeof data94 !== "string") {
              const err277 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/12/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err277];
              } else {
                vErrors.push(err277);
              }
              errors++;
            }
            if (!(data94 === "code_only" || data94 === "code_first" || data94 === "web_only")) {
              const err278 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/12/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[12].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err278];
              } else {
                vErrors.push(err278);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data95 = data.toValue;
            if (typeof data95 !== "string") {
              const err279 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/12/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err279];
              } else {
                vErrors.push(err279);
              }
              errors++;
            }
            if (!(data95 === "code_only" || data95 === "code_first" || data95 === "web_only")) {
              const err280 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/12/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema61.oneOf[12].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err280];
              } else {
                vErrors.push(err280);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data96 = data.reason;
            if (typeof data96 === "string") {
              if (func2(data96) < 1) {
                const err281 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/12/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err281];
                } else {
                  vErrors.push(err281);
                }
                errors++;
              }
            } else {
              const err282 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/12/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err282];
              } else {
                vErrors.push(err282);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data97 = data.citationRef;
            if (typeof data97 === "string") {
              if (!pattern4.test(data97)) {
                const err283 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err283];
                } else {
                  vErrors.push(err283);
                }
                errors++;
              }
            } else {
              const err284 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err284];
              } else {
                vErrors.push(err284);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data98 = data.expiresAt;
            if (typeof data98 === "string") {
              if (!pattern74.test(data98)) {
                const err285 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err285];
                } else {
                  vErrors.push(err285);
                }
                errors++;
              }
              if (!formats0(data98)) {
                const err286 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err286];
                } else {
                  vErrors.push(err286);
                }
                errors++;
              }
            } else {
              const err287 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err287];
              } else {
                vErrors.push(err287);
              }
              errors++;
            }
          }
        } else {
          const err288 = {
            instancePath,
            schemaPath: "#/oneOf/12/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err288];
          } else {
            vErrors.push(err288);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.knowledge.shared_scopes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err289 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err289];
            } else {
              vErrors.push(err289);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err290 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err290];
            } else {
              vErrors.push(err290);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err291 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err291];
            } else {
              vErrors.push(err291);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err292 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err292];
            } else {
              vErrors.push(err292);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err293 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err293];
            } else {
              vErrors.push(err293);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err294 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err294];
            } else {
              vErrors.push(err294);
            }
            errors++;
          }
          for (const key13 in data) {
            if (
              !(
                key13 === "widen" ||
                key13 === "targetKey" ||
                key13 === "fromBaseline" ||
                key13 === "toValue" ||
                key13 === "reason" ||
                key13 === "citationRef" ||
                key13 === "expiresAt"
              )
            ) {
              const err295 = {
                instancePath,
                schemaPath: "#/oneOf/13/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key13 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err295];
              } else {
                vErrors.push(err295);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err296 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/13/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err296];
              } else {
                vErrors.push(err296);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.knowledge.shared_scopes" !== data.targetKey) {
              const err297 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/13/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.knowledge.shared_scopes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err297];
              } else {
                vErrors.push(err297);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data101 = data.fromBaseline;
            if (Array.isArray(data101)) {
              const len8 = data101.length;
              for (let i16 = 0; i16 < len8; i16++) {
                let data102 = data101[i16];
                if (typeof data102 === "string") {
                  if (!pattern4.test(data102)) {
                    const err298 = {
                      instancePath: instancePath + "/fromBaseline/" + i16,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err298];
                    } else {
                      vErrors.push(err298);
                    }
                    errors++;
                  }
                } else {
                  const err299 = {
                    instancePath: instancePath + "/fromBaseline/" + i16,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err299];
                  } else {
                    vErrors.push(err299);
                  }
                  errors++;
                }
              }
              let i17 = data101.length;
              let j8;
              if (i17 > 1) {
                outer6: for (; i17--; ) {
                  for (j8 = i17; j8--; ) {
                    if (func0(data101[i17], data101[j8])) {
                      const err300 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/13/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i17, j: j8 },
                        message: "must NOT have duplicate items (items ## " + j8 + " and " + i17 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err300];
                      } else {
                        vErrors.push(err300);
                      }
                      errors++;
                      break outer6;
                    }
                  }
                }
              }
            } else {
              const err301 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/13/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err301];
              } else {
                vErrors.push(err301);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data103 = data.toValue;
            if (Array.isArray(data103)) {
              const len9 = data103.length;
              for (let i18 = 0; i18 < len9; i18++) {
                let data104 = data103[i18];
                if (typeof data104 === "string") {
                  if (!pattern4.test(data104)) {
                    const err302 = {
                      instancePath: instancePath + "/toValue/" + i18,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err302];
                    } else {
                      vErrors.push(err302);
                    }
                    errors++;
                  }
                } else {
                  const err303 = {
                    instancePath: instancePath + "/toValue/" + i18,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err303];
                  } else {
                    vErrors.push(err303);
                  }
                  errors++;
                }
              }
              let i19 = data103.length;
              let j9;
              if (i19 > 1) {
                outer7: for (; i19--; ) {
                  for (j9 = i19; j9--; ) {
                    if (func0(data103[i19], data103[j9])) {
                      const err304 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/13/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i19, j: j9 },
                        message: "must NOT have duplicate items (items ## " + j9 + " and " + i19 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err304];
                      } else {
                        vErrors.push(err304);
                      }
                      errors++;
                      break outer7;
                    }
                  }
                }
              }
            } else {
              const err305 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/13/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err305];
              } else {
                vErrors.push(err305);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data105 = data.reason;
            if (typeof data105 === "string") {
              if (func2(data105) < 1) {
                const err306 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/13/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err306];
                } else {
                  vErrors.push(err306);
                }
                errors++;
              }
            } else {
              const err307 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/13/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err307];
              } else {
                vErrors.push(err307);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data106 = data.citationRef;
            if (typeof data106 === "string") {
              if (!pattern4.test(data106)) {
                const err308 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err308];
                } else {
                  vErrors.push(err308);
                }
                errors++;
              }
            } else {
              const err309 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err309];
              } else {
                vErrors.push(err309);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data107 = data.expiresAt;
            if (typeof data107 === "string") {
              if (!pattern74.test(data107)) {
                const err310 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err310];
                } else {
                  vErrors.push(err310);
                }
                errors++;
              }
              if (!formats0(data107)) {
                const err311 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err311];
                } else {
                  vErrors.push(err311);
                }
                errors++;
              }
            } else {
              const err312 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err312];
              } else {
                vErrors.push(err312);
              }
              errors++;
            }
          }
        } else {
          const err313 = {
            instancePath,
            schemaPath: "#/oneOf/13/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err313];
          } else {
            vErrors.push(err313);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err314 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "targetKey", tagValue: tag0 },
          message: 'value of tag "targetKey" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err314];
        } else {
          vErrors.push(err314);
        }
        errors++;
      }
    } else {
      const err315 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "targetKey", tagValue: tag0 },
        message: 'tag "targetKey" must be string',
      };
      if (vErrors === null) {
        vErrors = [err315];
      } else {
        vErrors.push(err315);
      }
      errors++;
    }
  } else {
    const err316 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err316];
    } else {
      vErrors.push(err316);
    }
    errors++;
  }
  validate23.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate23.evaluated = { dynamicProps: true, dynamicItems: false };
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatch:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate20.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      if (!func1.call(schema31.properties, key0)) {
        const err0 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
    }
    if (data["project.skills.follow"] !== undefined) {
      let data0 = data["project.skills.follow"];
      if (typeof data0 !== "string" && data0 !== null) {
        const err1 = {
          instancePath: instancePath + "/project.skills.follow",
          schemaPath: "#/properties/project.skills.follow/type",
          keyword: "type",
          params: { type: schema31.properties["project.skills.follow"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
      if (!(data0 === "promoted" || data0 === "pinned" || data0 === null)) {
        const err2 = {
          instancePath: instancePath + "/project.skills.follow",
          schemaPath: "#/properties/project.skills.follow/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.skills.follow"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
    }
    if (data["project.skills.source"] !== undefined) {
      let data1 = data["project.skills.source"];
      const _errs5 = errors;
      let valid1 = false;
      let passing0 = null;
      const _errs6 = errors;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err3 = {
            instancePath: instancePath + "/project.skills.source",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
      } else {
        const err4 = {
          instancePath: instancePath + "/project.skills.source",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
      var _valid0 = _errs6 === errors;
      if (_valid0) {
        valid1 = true;
        passing0 = 0;
      }
      const _errs9 = errors;
      if (data1 !== null) {
        const err5 = {
          instancePath: instancePath + "/project.skills.source",
          schemaPath: "#/properties/project.skills.source/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
      var _valid0 = _errs9 === errors;
      if (_valid0 && valid1) {
        valid1 = false;
        passing0 = [passing0, 1];
      } else {
        if (_valid0) {
          valid1 = true;
          passing0 = 1;
        }
      }
      if (!valid1) {
        const err6 = {
          instancePath: instancePath + "/project.skills.source",
          schemaPath: "#/properties/project.skills.source/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing0 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      } else {
        errors = _errs5;
        if (vErrors !== null) {
          if (_errs5) {
            vErrors.length = _errs5;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["runtime.resolve_at"] !== undefined) {
      let data2 = data["runtime.resolve_at"];
      if (typeof data2 !== "string" && data2 !== null) {
        const err7 = {
          instancePath: instancePath + "/runtime.resolve_at",
          schemaPath: "#/properties/runtime.resolve_at/type",
          keyword: "type",
          params: { type: schema31.properties["runtime.resolve_at"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
      if (!(data2 === "stage" || data2 === "session" || data2 === null)) {
        const err8 = {
          instancePath: instancePath + "/runtime.resolve_at",
          schemaPath: "#/properties/runtime.resolve_at/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["runtime.resolve_at"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
    }
    if (data["project.work_types.{id}.pack_version"] !== undefined) {
      let data3 = data["project.work_types.{id}.pack_version"];
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        for (const key1 in data3) {
          if (!pattern5.test(key1)) {
            const err9 = {
              instancePath: instancePath + "/project.work_types.{id}.pack_version",
              schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
        }
        for (const key2 in data3) {
          if (pattern5.test(key2)) {
            let data4 = data3[key2];
            if (typeof data4 !== "string" && data4 !== null) {
              const err10 = {
                instancePath:
                  instancePath +
                  "/project.work_types.{id}.pack_version/" +
                  key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/project.work_types.%7Bid%7D.pack_version/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["project.work_types.{id}.pack_version"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be string,null",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
            if (typeof data4 === "string") {
              if (!pattern7.test(data4)) {
                const err11 = {
                  instancePath:
                    instancePath +
                    "/project.work_types.{id}.pack_version/" +
                    key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/project.work_types.%7Bid%7D.pack_version/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
                  message:
                    'must match pattern "' + "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
            }
          }
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/project.work_types.{id}.pack_version",
          schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
    if (data["pack.work_type.{id}.migrate_in_flight"] !== undefined) {
      let data5 = data["pack.work_type.{id}.migrate_in_flight"];
      if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
        for (const key3 in data5) {
          if (!pattern5.test(key3)) {
            const err13 = {
              instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
              schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key3 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
        }
        for (const key4 in data5) {
          if (pattern5.test(key4)) {
            let data6 = data5[key4];
            if (typeof data6 !== "string" && data6 !== null) {
              const err14 = {
                instancePath:
                  instancePath +
                  "/pack.work_type.{id}.migrate_in_flight/" +
                  key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["pack.work_type.{id}.migrate_in_flight"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be string,null",
              };
              if (vErrors === null) {
                vErrors = [err14];
              } else {
                vErrors.push(err14);
              }
              errors++;
            }
            if (!(data6 === "never" || data6 === "eligible_boundary" || data6 === null)) {
              const err15 = {
                instancePath:
                  instancePath +
                  "/pack.work_type.{id}.migrate_in_flight/" +
                  key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                keyword: "enum",
                params: {
                  allowedValues:
                    schema31.properties["pack.work_type.{id}.migrate_in_flight"].patternProperties[
                      "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                    ].enum,
                },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
            }
          }
        }
      } else {
        const err16 = {
          instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
          schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data["promotion.strategy.{kind}"] !== undefined) {
      let data7 = data["promotion.strategy.{kind}"];
      if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
        for (const key5 in data7) {
          if (!pattern5.test(key5)) {
            const err17 = {
              instancePath: instancePath + "/promotion.strategy.{kind}",
              schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key5 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
        }
        for (const key6 in data7) {
          if (pattern5.test(key6)) {
            let data8 = data7[key6];
            if (typeof data8 !== "string" && data8 !== null) {
              const err18 = {
                instancePath:
                  instancePath + "/promotion.strategy.{kind}/" + key6.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/promotion.strategy.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["promotion.strategy.{kind}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be string,null",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
            if (!(data8 === "all_at_once" || data8 === "canary" || data8 === null)) {
              const err19 = {
                instancePath:
                  instancePath + "/promotion.strategy.{kind}/" + key6.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/promotion.strategy.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                keyword: "enum",
                params: {
                  allowedValues:
                    schema31.properties["promotion.strategy.{kind}"].patternProperties[
                      "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                    ].enum,
                },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/promotion.strategy.{kind}",
          schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err20];
        } else {
          vErrors.push(err20);
        }
        errors++;
      }
    }
    if (data["machine.release.channel"] !== undefined) {
      let data9 = data["machine.release.channel"];
      if (typeof data9 !== "string" && data9 !== null) {
        const err21 = {
          instancePath: instancePath + "/machine.release.channel",
          schemaPath: "#/properties/machine.release.channel/type",
          keyword: "type",
          params: { type: schema31.properties["machine.release.channel"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
      if (!(data9 === "stable" || data9 === "candidate" || data9 === null)) {
        const err22 = {
          instancePath: instancePath + "/machine.release.channel",
          schemaPath: "#/properties/machine.release.channel/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["machine.release.channel"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data["project.release.allow_canary"] !== undefined) {
      let data10 = data["project.release.allow_canary"];
      if (typeof data10 !== "boolean" && data10 !== null) {
        const err23 = {
          instancePath: instancePath + "/project.release.allow_canary",
          schemaPath: "#/properties/project.release.allow_canary/type",
          keyword: "type",
          params: { type: schema31.properties["project.release.allow_canary"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
    }
    if (data["user.release.canary_scope"] !== undefined) {
      let data11 = data["user.release.canary_scope"];
      if (!(data11 && typeof data11 == "object" && !Array.isArray(data11)) && data11 !== null) {
        const err24 = {
          instancePath: instancePath + "/user.release.canary_scope",
          schemaPath: "#/properties/user.release.canary_scope/type",
          keyword: "type",
          params: { type: schema31.properties["user.release.canary_scope"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err24];
        } else {
          vErrors.push(err24);
        }
        errors++;
      }
      if (data11 && typeof data11 == "object" && !Array.isArray(data11)) {
        if (data11.work_types === undefined) {
          const err25 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "work_types" },
            message: "must have required property '" + "work_types" + "'",
          };
          if (vErrors === null) {
            vErrors = [err25];
          } else {
            vErrors.push(err25);
          }
          errors++;
        }
        if (data11.share === undefined) {
          const err26 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "share" },
            message: "must have required property '" + "share" + "'",
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
        if (data11.soak_runs === undefined) {
          const err27 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "soak_runs" },
            message: "must have required property '" + "soak_runs" + "'",
          };
          if (vErrors === null) {
            vErrors = [err27];
          } else {
            vErrors.push(err27);
          }
          errors++;
        }
        if (data11.reversible_only === undefined) {
          const err28 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "reversible_only" },
            message: "must have required property '" + "reversible_only" + "'",
          };
          if (vErrors === null) {
            vErrors = [err28];
          } else {
            vErrors.push(err28);
          }
          errors++;
        }
        for (const key7 in data11) {
          if (!(key7 === "work_types" || key7 === "share" || key7 === "soak_runs" || key7 === "reversible_only")) {
            const err29 = {
              instancePath: instancePath + "/user.release.canary_scope",
              schemaPath: "#/properties/user.release.canary_scope/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key7 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
        }
        if (data11.work_types !== undefined) {
          let data12 = data11.work_types;
          if (Array.isArray(data12)) {
            const len0 = data12.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data13 = data12[i0];
              if (typeof data13 === "string") {
                if (!pattern12.test(data13)) {
                  const err30 = {
                    instancePath: instancePath + "/user.release.canary_scope/work_types/" + i0,
                    schemaPath: "#/properties/user.release.canary_scope/properties/work_types/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err30];
                  } else {
                    vErrors.push(err30);
                  }
                  errors++;
                }
              } else {
                const err31 = {
                  instancePath: instancePath + "/user.release.canary_scope/work_types/" + i0,
                  schemaPath: "#/properties/user.release.canary_scope/properties/work_types/items/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
              }
            }
          } else {
            const err32 = {
              instancePath: instancePath + "/user.release.canary_scope/work_types",
              schemaPath: "#/properties/user.release.canary_scope/properties/work_types/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
        }
        if (data11.share !== undefined) {
          let data14 = data11.share;
          if (typeof data14 == "number" && isFinite(data14)) {
            if (data14 > 1 || isNaN(data14)) {
              const err33 = {
                instancePath: instancePath + "/user.release.canary_scope/share",
                schemaPath: "#/properties/user.release.canary_scope/properties/share/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 1 },
                message: "must be <= 1",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
            if (data14 < 0 || isNaN(data14)) {
              const err34 = {
                instancePath: instancePath + "/user.release.canary_scope/share",
                schemaPath: "#/properties/user.release.canary_scope/properties/share/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          } else {
            const err35 = {
              instancePath: instancePath + "/user.release.canary_scope/share",
              schemaPath: "#/properties/user.release.canary_scope/properties/share/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
        }
        if (data11.soak_runs !== undefined) {
          let data15 = data11.soak_runs;
          if (!(typeof data15 == "number" && !(data15 % 1) && !isNaN(data15) && isFinite(data15))) {
            const err36 = {
              instancePath: instancePath + "/user.release.canary_scope/soak_runs",
              schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err36];
            } else {
              vErrors.push(err36);
            }
            errors++;
          }
          if (typeof data15 == "number" && isFinite(data15)) {
            if (data15 > 9007199254740991 || isNaN(data15)) {
              const err37 = {
                instancePath: instancePath + "/user.release.canary_scope/soak_runs",
                schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
            if (data15 < 1 || isNaN(data15)) {
              const err38 = {
                instancePath: instancePath + "/user.release.canary_scope/soak_runs",
                schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
          }
        }
        if (data11.reversible_only !== undefined) {
          if (typeof data11.reversible_only !== "boolean") {
            const err39 = {
              instancePath: instancePath + "/user.release.canary_scope/reversible_only",
              schemaPath: "#/properties/user.release.canary_scope/properties/reversible_only/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err39];
            } else {
              vErrors.push(err39);
            }
            errors++;
          }
        }
      }
    }
    if (data["user.release.promote_after"] !== undefined) {
      let data17 = data["user.release.promote_after"];
      if (!(data17 && typeof data17 == "object" && !Array.isArray(data17)) && data17 !== null) {
        const err40 = {
          instancePath: instancePath + "/user.release.promote_after",
          schemaPath: "#/properties/user.release.promote_after/type",
          keyword: "type",
          params: { type: schema31.properties["user.release.promote_after"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err40];
        } else {
          vErrors.push(err40);
        }
        errors++;
      }
      if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
        if (data17.exposed_items === undefined) {
          const err41 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "exposed_items" },
            message: "must have required property '" + "exposed_items" + "'",
          };
          if (vErrors === null) {
            vErrors = [err41];
          } else {
            vErrors.push(err41);
          }
          errors++;
        }
        if (data17.max_failures === undefined) {
          const err42 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "max_failures" },
            message: "must have required property '" + "max_failures" + "'",
          };
          if (vErrors === null) {
            vErrors = [err42];
          } else {
            vErrors.push(err42);
          }
          errors++;
        }
        if (data17.required_capabilities_exercised === undefined) {
          const err43 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "required_capabilities_exercised" },
            message: "must have required property '" + "required_capabilities_exercised" + "'",
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        for (const key8 in data17) {
          if (!(key8 === "exposed_items" || key8 === "max_failures" || key8 === "required_capabilities_exercised")) {
            const err44 = {
              instancePath: instancePath + "/user.release.promote_after",
              schemaPath: "#/properties/user.release.promote_after/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key8 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err44];
            } else {
              vErrors.push(err44);
            }
            errors++;
          }
        }
        if (data17.exposed_items !== undefined) {
          let data18 = data17.exposed_items;
          if (!(typeof data18 == "number" && !(data18 % 1) && !isNaN(data18) && isFinite(data18))) {
            const err45 = {
              instancePath: instancePath + "/user.release.promote_after/exposed_items",
              schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          if (typeof data18 == "number" && isFinite(data18)) {
            if (data18 > 9007199254740991 || isNaN(data18)) {
              const err46 = {
                instancePath: instancePath + "/user.release.promote_after/exposed_items",
                schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
            if (data18 < 1 || isNaN(data18)) {
              const err47 = {
                instancePath: instancePath + "/user.release.promote_after/exposed_items",
                schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
          }
        }
        if (data17.max_failures !== undefined) {
          let data19 = data17.max_failures;
          if (!(typeof data19 == "number" && !(data19 % 1) && !isNaN(data19) && isFinite(data19))) {
            const err48 = {
              instancePath: instancePath + "/user.release.promote_after/max_failures",
              schemaPath: "#/properties/user.release.promote_after/properties/max_failures/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err48];
            } else {
              vErrors.push(err48);
            }
            errors++;
          }
          if (typeof data19 == "number" && isFinite(data19)) {
            if (data19 > 9007199254740991 || isNaN(data19)) {
              const err49 = {
                instancePath: instancePath + "/user.release.promote_after/max_failures",
                schemaPath: "#/properties/user.release.promote_after/properties/max_failures/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            if (data19 < 0 || isNaN(data19)) {
              const err50 = {
                instancePath: instancePath + "/user.release.promote_after/max_failures",
                schemaPath: "#/properties/user.release.promote_after/properties/max_failures/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
          }
        }
        if (data17.required_capabilities_exercised !== undefined) {
          if (typeof data17.required_capabilities_exercised !== "boolean") {
            const err51 = {
              instancePath: instancePath + "/user.release.promote_after/required_capabilities_exercised",
              schemaPath: "#/properties/user.release.promote_after/properties/required_capabilities_exercised/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err51];
            } else {
              vErrors.push(err51);
            }
            errors++;
          }
        }
      }
    }
    if (data["user.release.rollback_on"] !== undefined) {
      let data21 = data["user.release.rollback_on"];
      if (!(data21 && typeof data21 == "object" && !Array.isArray(data21)) && data21 !== null) {
        const err52 = {
          instancePath: instancePath + "/user.release.rollback_on",
          schemaPath: "#/properties/user.release.rollback_on/type",
          keyword: "type",
          params: { type: schema31.properties["user.release.rollback_on"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err52];
        } else {
          vErrors.push(err52);
        }
        errors++;
      }
      if (data21 && typeof data21 == "object" && !Array.isArray(data21)) {
        if (data21.same_signature_occurrences === undefined) {
          const err53 = {
            instancePath: instancePath + "/user.release.rollback_on",
            schemaPath: "#/properties/user.release.rollback_on/required",
            keyword: "required",
            params: { missingProperty: "same_signature_occurrences" },
            message: "must have required property '" + "same_signature_occurrences" + "'",
          };
          if (vErrors === null) {
            vErrors = [err53];
          } else {
            vErrors.push(err53);
          }
          errors++;
        }
        for (const key9 in data21) {
          if (!(key9 === "same_signature_occurrences")) {
            const err54 = {
              instancePath: instancePath + "/user.release.rollback_on",
              schemaPath: "#/properties/user.release.rollback_on/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key9 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err54];
            } else {
              vErrors.push(err54);
            }
            errors++;
          }
        }
        if (data21.same_signature_occurrences !== undefined) {
          let data22 = data21.same_signature_occurrences;
          if (!(typeof data22 == "number" && !(data22 % 1) && !isNaN(data22) && isFinite(data22))) {
            const err55 = {
              instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
              schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err55];
            } else {
              vErrors.push(err55);
            }
            errors++;
          }
          if (typeof data22 == "number" && isFinite(data22)) {
            if (data22 > 9007199254740991 || isNaN(data22)) {
              const err56 = {
                instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
                schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err56];
              } else {
                vErrors.push(err56);
              }
              errors++;
            }
            if (data22 < 1 || isNaN(data22)) {
              const err57 = {
                instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
                schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err57];
              } else {
                vErrors.push(err57);
              }
              errors++;
            }
          }
        }
      }
    }
    if (data["user.release.auto_rollback"] !== undefined) {
      let data23 = data["user.release.auto_rollback"];
      if (typeof data23 !== "boolean" && data23 !== null) {
        const err58 = {
          instancePath: instancePath + "/user.release.auto_rollback",
          schemaPath: "#/properties/user.release.auto_rollback/type",
          keyword: "type",
          params: { type: schema31.properties["user.release.auto_rollback"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err58];
        } else {
          vErrors.push(err58);
        }
        errors++;
      }
    }
    if (data["user.release.max_live_builds"] !== undefined) {
      let data24 = data["user.release.max_live_builds"];
      if (!(typeof data24 == "number" && !(data24 % 1) && !isNaN(data24) && isFinite(data24)) && data24 !== null) {
        const err59 = {
          instancePath: instancePath + "/user.release.max_live_builds",
          schemaPath: "#/properties/user.release.max_live_builds/type",
          keyword: "type",
          params: { type: schema31.properties["user.release.max_live_builds"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err59];
        } else {
          vErrors.push(err59);
        }
        errors++;
      }
      if (typeof data24 == "number" && isFinite(data24)) {
        if (data24 > 2 || isNaN(data24)) {
          const err60 = {
            instancePath: instancePath + "/user.release.max_live_builds",
            schemaPath: "#/properties/user.release.max_live_builds/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 2 },
            message: "must be <= 2",
          };
          if (vErrors === null) {
            vErrors = [err60];
          } else {
            vErrors.push(err60);
          }
          errors++;
        }
        if (data24 < 1 || isNaN(data24)) {
          const err61 = {
            instancePath: instancePath + "/user.release.max_live_builds",
            schemaPath: "#/properties/user.release.max_live_builds/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err61];
          } else {
            vErrors.push(err61);
          }
          errors++;
        }
      }
    }
    if (data["user.evals.schedule"] !== undefined) {
      let data25 = data["user.evals.schedule"];
      if (!(data25 && typeof data25 == "object" && !Array.isArray(data25)) && data25 !== null) {
        const err62 = {
          instancePath: instancePath + "/user.evals.schedule",
          schemaPath: "#/properties/user.evals.schedule/type",
          keyword: "type",
          params: { type: schema31.properties["user.evals.schedule"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err62];
        } else {
          vErrors.push(err62);
        }
        errors++;
      }
      if (data25 && typeof data25 == "object" && !Array.isArray(data25)) {
        if (data25.nightly === undefined) {
          const err63 = {
            instancePath: instancePath + "/user.evals.schedule",
            schemaPath: "#/properties/user.evals.schedule/required",
            keyword: "required",
            params: { missingProperty: "nightly" },
            message: "must have required property '" + "nightly" + "'",
          };
          if (vErrors === null) {
            vErrors = [err63];
          } else {
            vErrors.push(err63);
          }
          errors++;
        }
        if (data25.on_candidate_change === undefined) {
          const err64 = {
            instancePath: instancePath + "/user.evals.schedule",
            schemaPath: "#/properties/user.evals.schedule/required",
            keyword: "required",
            params: { missingProperty: "on_candidate_change" },
            message: "must have required property '" + "on_candidate_change" + "'",
          };
          if (vErrors === null) {
            vErrors = [err64];
          } else {
            vErrors.push(err64);
          }
          errors++;
        }
        for (const key10 in data25) {
          if (!(key10 === "nightly" || key10 === "on_candidate_change")) {
            const err65 = {
              instancePath: instancePath + "/user.evals.schedule",
              schemaPath: "#/properties/user.evals.schedule/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key10 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err65];
            } else {
              vErrors.push(err65);
            }
            errors++;
          }
        }
        if (data25.nightly !== undefined) {
          if (typeof data25.nightly !== "boolean") {
            const err66 = {
              instancePath: instancePath + "/user.evals.schedule/nightly",
              schemaPath: "#/properties/user.evals.schedule/properties/nightly/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
        }
        if (data25.on_candidate_change !== undefined) {
          if (typeof data25.on_candidate_change !== "boolean") {
            const err67 = {
              instancePath: instancePath + "/user.evals.schedule/on_candidate_change",
              schemaPath: "#/properties/user.evals.schedule/properties/on_candidate_change/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err67];
            } else {
              vErrors.push(err67);
            }
            errors++;
          }
        }
      }
    }
    if (data["providers.cli_update_cadence"] !== undefined) {
      let data28 = data["providers.cli_update_cadence"];
      const _errs71 = errors;
      let valid12 = false;
      let passing1 = null;
      const _errs72 = errors;
      if (typeof data28 === "string") {
        if (!pattern13.test(data28)) {
          const err68 = {
            instancePath: instancePath + "/providers.cli_update_cadence",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err68];
          } else {
            vErrors.push(err68);
          }
          errors++;
        }
      } else {
        const err69 = {
          instancePath: instancePath + "/providers.cli_update_cadence",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err69];
        } else {
          vErrors.push(err69);
        }
        errors++;
      }
      var _valid1 = _errs72 === errors;
      if (_valid1) {
        valid12 = true;
        passing1 = 0;
      }
      const _errs75 = errors;
      if (data28 !== null) {
        const err70 = {
          instancePath: instancePath + "/providers.cli_update_cadence",
          schemaPath: "#/properties/providers.cli_update_cadence/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err70];
        } else {
          vErrors.push(err70);
        }
        errors++;
      }
      var _valid1 = _errs75 === errors;
      if (_valid1 && valid12) {
        valid12 = false;
        passing1 = [passing1, 1];
      } else {
        if (_valid1) {
          valid12 = true;
          passing1 = 1;
        }
      }
      if (!valid12) {
        const err71 = {
          instancePath: instancePath + "/providers.cli_update_cadence",
          schemaPath: "#/properties/providers.cli_update_cadence/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing1 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err71];
        } else {
          vErrors.push(err71);
        }
        errors++;
      } else {
        errors = _errs71;
        if (vErrors !== null) {
          if (_errs71) {
            vErrors.length = _errs71;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["contracts.supported_majors"] !== undefined) {
      let data29 = data["contracts.supported_majors"];
      if (!(typeof data29 == "number" && !(data29 % 1) && !isNaN(data29) && isFinite(data29)) && data29 !== null) {
        const err72 = {
          instancePath: instancePath + "/contracts.supported_majors",
          schemaPath: "#/properties/contracts.supported_majors/type",
          keyword: "type",
          params: { type: schema31.properties["contracts.supported_majors"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err72];
        } else {
          vErrors.push(err72);
        }
        errors++;
      }
      if (typeof data29 == "number" && isFinite(data29)) {
        if (data29 > 9007199254740991 || isNaN(data29)) {
          const err73 = {
            instancePath: instancePath + "/contracts.supported_majors",
            schemaPath: "#/properties/contracts.supported_majors/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err73];
          } else {
            vErrors.push(err73);
          }
          errors++;
        }
        if (data29 < 1 || isNaN(data29)) {
          const err74 = {
            instancePath: instancePath + "/contracts.supported_majors",
            schemaPath: "#/properties/contracts.supported_majors/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err74];
          } else {
            vErrors.push(err74);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.max_sessions"] !== undefined) {
      let data30 = data["machine.parallelism.max_sessions"];
      if (!(typeof data30 == "number" && !(data30 % 1) && !isNaN(data30) && isFinite(data30)) && data30 !== null) {
        const err75 = {
          instancePath: instancePath + "/machine.parallelism.max_sessions",
          schemaPath: "#/properties/machine.parallelism.max_sessions/type",
          keyword: "type",
          params: { type: schema31.properties["machine.parallelism.max_sessions"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err75];
        } else {
          vErrors.push(err75);
        }
        errors++;
      }
      if (typeof data30 == "number" && isFinite(data30)) {
        if (data30 > 9007199254740991 || isNaN(data30)) {
          const err76 = {
            instancePath: instancePath + "/machine.parallelism.max_sessions",
            schemaPath: "#/properties/machine.parallelism.max_sessions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err76];
          } else {
            vErrors.push(err76);
          }
          errors++;
        }
        if (data30 < 1 || isNaN(data30)) {
          const err77 = {
            instancePath: instancePath + "/machine.parallelism.max_sessions",
            schemaPath: "#/properties/machine.parallelism.max_sessions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err77];
          } else {
            vErrors.push(err77);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.claude"] !== undefined) {
      let data31 = data["machine.parallelism.provider.claude"];
      if (!(typeof data31 == "number" && !(data31 % 1) && !isNaN(data31) && isFinite(data31)) && data31 !== null) {
        const err78 = {
          instancePath: instancePath + "/machine.parallelism.provider.claude",
          schemaPath: "#/properties/machine.parallelism.provider.claude/type",
          keyword: "type",
          params: { type: schema31.properties["machine.parallelism.provider.claude"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err78];
        } else {
          vErrors.push(err78);
        }
        errors++;
      }
      if (typeof data31 == "number" && isFinite(data31)) {
        if (data31 > 9007199254740991 || isNaN(data31)) {
          const err79 = {
            instancePath: instancePath + "/machine.parallelism.provider.claude",
            schemaPath: "#/properties/machine.parallelism.provider.claude/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err79];
          } else {
            vErrors.push(err79);
          }
          errors++;
        }
        if (data31 < 1 || isNaN(data31)) {
          const err80 = {
            instancePath: instancePath + "/machine.parallelism.provider.claude",
            schemaPath: "#/properties/machine.parallelism.provider.claude/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err80];
          } else {
            vErrors.push(err80);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.codex"] !== undefined) {
      let data32 = data["machine.parallelism.provider.codex"];
      if (!(typeof data32 == "number" && !(data32 % 1) && !isNaN(data32) && isFinite(data32)) && data32 !== null) {
        const err81 = {
          instancePath: instancePath + "/machine.parallelism.provider.codex",
          schemaPath: "#/properties/machine.parallelism.provider.codex/type",
          keyword: "type",
          params: { type: schema31.properties["machine.parallelism.provider.codex"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err81];
        } else {
          vErrors.push(err81);
        }
        errors++;
      }
      if (typeof data32 == "number" && isFinite(data32)) {
        if (data32 > 9007199254740991 || isNaN(data32)) {
          const err82 = {
            instancePath: instancePath + "/machine.parallelism.provider.codex",
            schemaPath: "#/properties/machine.parallelism.provider.codex/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err82];
          } else {
            vErrors.push(err82);
          }
          errors++;
        }
        if (data32 < 1 || isNaN(data32)) {
          const err83 = {
            instancePath: instancePath + "/machine.parallelism.provider.codex",
            schemaPath: "#/properties/machine.parallelism.provider.codex/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err83];
          } else {
            vErrors.push(err83);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.agy"] !== undefined) {
      let data33 = data["machine.parallelism.provider.agy"];
      if (!(typeof data33 == "number" && !(data33 % 1) && !isNaN(data33) && isFinite(data33)) && data33 !== null) {
        const err84 = {
          instancePath: instancePath + "/machine.parallelism.provider.agy",
          schemaPath: "#/properties/machine.parallelism.provider.agy/type",
          keyword: "type",
          params: { type: schema31.properties["machine.parallelism.provider.agy"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err84];
        } else {
          vErrors.push(err84);
        }
        errors++;
      }
      if (typeof data33 == "number" && isFinite(data33)) {
        if (data33 > 9007199254740991 || isNaN(data33)) {
          const err85 = {
            instancePath: instancePath + "/machine.parallelism.provider.agy",
            schemaPath: "#/properties/machine.parallelism.provider.agy/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err85];
          } else {
            vErrors.push(err85);
          }
          errors++;
        }
        if (data33 < 1 || isNaN(data33)) {
          const err86 = {
            instancePath: instancePath + "/machine.parallelism.provider.agy",
            schemaPath: "#/properties/machine.parallelism.provider.agy/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err86];
          } else {
            vErrors.push(err86);
          }
          errors++;
        }
      }
    }
    if (data["machine.concurrency.communicator_reserve"] !== undefined) {
      let data34 = data["machine.concurrency.communicator_reserve"];
      if (!(typeof data34 == "number" && !(data34 % 1) && !isNaN(data34) && isFinite(data34)) && data34 !== null) {
        const err87 = {
          instancePath: instancePath + "/machine.concurrency.communicator_reserve",
          schemaPath: "#/properties/machine.concurrency.communicator_reserve/type",
          keyword: "type",
          params: { type: schema31.properties["machine.concurrency.communicator_reserve"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err87];
        } else {
          vErrors.push(err87);
        }
        errors++;
      }
      if (typeof data34 == "number" && isFinite(data34)) {
        if (data34 > 9007199254740991 || isNaN(data34)) {
          const err88 = {
            instancePath: instancePath + "/machine.concurrency.communicator_reserve",
            schemaPath: "#/properties/machine.concurrency.communicator_reserve/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err88];
          } else {
            vErrors.push(err88);
          }
          errors++;
        }
        if (data34 < 1 || isNaN(data34)) {
          const err89 = {
            instancePath: instancePath + "/machine.concurrency.communicator_reserve",
            schemaPath: "#/properties/machine.concurrency.communicator_reserve/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err89];
          } else {
            vErrors.push(err89);
          }
          errors++;
        }
      }
    }
    if (data["user.parallelism.global_max"] !== undefined) {
      let data35 = data["user.parallelism.global_max"];
      if (!(typeof data35 == "number" && !(data35 % 1) && !isNaN(data35) && isFinite(data35)) && data35 !== null) {
        const err90 = {
          instancePath: instancePath + "/user.parallelism.global_max",
          schemaPath: "#/properties/user.parallelism.global_max/type",
          keyword: "type",
          params: { type: schema31.properties["user.parallelism.global_max"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err90];
        } else {
          vErrors.push(err90);
        }
        errors++;
      }
      if (typeof data35 == "number" && isFinite(data35)) {
        if (data35 > 9007199254740991 || isNaN(data35)) {
          const err91 = {
            instancePath: instancePath + "/user.parallelism.global_max",
            schemaPath: "#/properties/user.parallelism.global_max/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err91];
          } else {
            vErrors.push(err91);
          }
          errors++;
        }
        if (data35 < 1 || isNaN(data35)) {
          const err92 = {
            instancePath: instancePath + "/user.parallelism.global_max",
            schemaPath: "#/properties/user.parallelism.global_max/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err92];
          } else {
            vErrors.push(err92);
          }
          errors++;
        }
      }
    }
    if (data["project.parallelism.max_sessions"] !== undefined) {
      let data36 = data["project.parallelism.max_sessions"];
      if (!(typeof data36 == "number" && !(data36 % 1) && !isNaN(data36) && isFinite(data36)) && data36 !== null) {
        const err93 = {
          instancePath: instancePath + "/project.parallelism.max_sessions",
          schemaPath: "#/properties/project.parallelism.max_sessions/type",
          keyword: "type",
          params: { type: schema31.properties["project.parallelism.max_sessions"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err93];
        } else {
          vErrors.push(err93);
        }
        errors++;
      }
      if (typeof data36 == "number" && isFinite(data36)) {
        if (data36 > 9007199254740991 || isNaN(data36)) {
          const err94 = {
            instancePath: instancePath + "/project.parallelism.max_sessions",
            schemaPath: "#/properties/project.parallelism.max_sessions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err94];
          } else {
            vErrors.push(err94);
          }
          errors++;
        }
        if (data36 < 1 || isNaN(data36)) {
          const err95 = {
            instancePath: instancePath + "/project.parallelism.max_sessions",
            schemaPath: "#/properties/project.parallelism.max_sessions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err95];
          } else {
            vErrors.push(err95);
          }
          errors++;
        }
      }
    }
    if (data["project.parallelism.per_item"] !== undefined) {
      let data37 = data["project.parallelism.per_item"];
      if (!(typeof data37 == "number" && !(data37 % 1) && !isNaN(data37) && isFinite(data37)) && data37 !== null) {
        const err96 = {
          instancePath: instancePath + "/project.parallelism.per_item",
          schemaPath: "#/properties/project.parallelism.per_item/type",
          keyword: "type",
          params: { type: schema31.properties["project.parallelism.per_item"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err96];
        } else {
          vErrors.push(err96);
        }
        errors++;
      }
      if (typeof data37 == "number" && isFinite(data37)) {
        if (data37 > 9007199254740991 || isNaN(data37)) {
          const err97 = {
            instancePath: instancePath + "/project.parallelism.per_item",
            schemaPath: "#/properties/project.parallelism.per_item/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err97];
          } else {
            vErrors.push(err97);
          }
          errors++;
        }
        if (data37 < 1 || isNaN(data37)) {
          const err98 = {
            instancePath: instancePath + "/project.parallelism.per_item",
            schemaPath: "#/properties/project.parallelism.per_item/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err98];
          } else {
            vErrors.push(err98);
          }
          errors++;
        }
      }
    }
    if (data["leases.max_wait_hold"] !== undefined) {
      let data38 = data["leases.max_wait_hold"];
      const _errs96 = errors;
      let valid14 = false;
      let passing2 = null;
      const _errs97 = errors;
      if (typeof data38 === "string") {
        if (!pattern13.test(data38)) {
          const err99 = {
            instancePath: instancePath + "/leases.max_wait_hold",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err99];
          } else {
            vErrors.push(err99);
          }
          errors++;
        }
      } else {
        const err100 = {
          instancePath: instancePath + "/leases.max_wait_hold",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err100];
        } else {
          vErrors.push(err100);
        }
        errors++;
      }
      var _valid2 = _errs97 === errors;
      if (_valid2) {
        valid14 = true;
        passing2 = 0;
      }
      const _errs100 = errors;
      if (data38 !== null) {
        const err101 = {
          instancePath: instancePath + "/leases.max_wait_hold",
          schemaPath: "#/properties/leases.max_wait_hold/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err101];
        } else {
          vErrors.push(err101);
        }
        errors++;
      }
      var _valid2 = _errs100 === errors;
      if (_valid2 && valid14) {
        valid14 = false;
        passing2 = [passing2, 1];
      } else {
        if (_valid2) {
          valid14 = true;
          passing2 = 1;
        }
      }
      if (!valid14) {
        const err102 = {
          instancePath: instancePath + "/leases.max_wait_hold",
          schemaPath: "#/properties/leases.max_wait_hold/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing2 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err102];
        } else {
          vErrors.push(err102);
        }
        errors++;
      } else {
        errors = _errs96;
        if (vErrors !== null) {
          if (_errs96) {
            vErrors.length = _errs96;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["items.max_lineage_depth"] !== undefined) {
      let data39 = data["items.max_lineage_depth"];
      if (!(typeof data39 == "number" && !(data39 % 1) && !isNaN(data39) && isFinite(data39)) && data39 !== null) {
        const err103 = {
          instancePath: instancePath + "/items.max_lineage_depth",
          schemaPath: "#/properties/items.max_lineage_depth/type",
          keyword: "type",
          params: { type: schema31.properties["items.max_lineage_depth"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err103];
        } else {
          vErrors.push(err103);
        }
        errors++;
      }
      if (typeof data39 == "number" && isFinite(data39)) {
        if (data39 > 9007199254740991 || isNaN(data39)) {
          const err104 = {
            instancePath: instancePath + "/items.max_lineage_depth",
            schemaPath: "#/properties/items.max_lineage_depth/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err104];
          } else {
            vErrors.push(err104);
          }
          errors++;
        }
        if (data39 < 1 || isNaN(data39)) {
          const err105 = {
            instancePath: instancePath + "/items.max_lineage_depth",
            schemaPath: "#/properties/items.max_lineage_depth/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err105];
          } else {
            vErrors.push(err105);
          }
          errors++;
        }
      }
    }
    if (data["work_type.{id}.loop_caps.{edge}"] !== undefined) {
      let data40 = data["work_type.{id}.loop_caps.{edge}"];
      if (data40 && typeof data40 == "object" && !Array.isArray(data40)) {
        for (const key11 in data40) {
          if (!pattern15.test(key11)) {
            const err106 = {
              instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
              schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key11 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err106];
            } else {
              vErrors.push(err106);
            }
            errors++;
          }
        }
        for (const key12 in data40) {
          if (pattern15.test(key12)) {
            let data41 = data40[key12];
            if (
              !(typeof data41 == "number" && !(data41 % 1) && !isNaN(data41) && isFinite(data41)) &&
              data41 !== null
            ) {
              const err107 = {
                instancePath:
                  instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["work_type.{id}.loop_caps.{edge}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be integer,null",
              };
              if (vErrors === null) {
                vErrors = [err107];
              } else {
                vErrors.push(err107);
              }
              errors++;
            }
            if (typeof data41 == "number" && isFinite(data41)) {
              if (data41 > 9007199254740991 || isNaN(data41)) {
                const err108 = {
                  instancePath:
                    instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err108];
                } else {
                  vErrors.push(err108);
                }
                errors++;
              }
              if (data41 < 1 || isNaN(data41)) {
                const err109 = {
                  instancePath:
                    instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err109];
                } else {
                  vErrors.push(err109);
                }
                errors++;
              }
            }
          }
        }
      } else {
        const err110 = {
          instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
          schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err110];
        } else {
          vErrors.push(err110);
        }
        errors++;
      }
    }
    if (data["limits.max_transitions"] !== undefined) {
      let data42 = data["limits.max_transitions"];
      if (!(typeof data42 == "number" && !(data42 % 1) && !isNaN(data42) && isFinite(data42)) && data42 !== null) {
        const err111 = {
          instancePath: instancePath + "/limits.max_transitions",
          schemaPath: "#/properties/limits.max_transitions/type",
          keyword: "type",
          params: { type: schema31.properties["limits.max_transitions"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err111];
        } else {
          vErrors.push(err111);
        }
        errors++;
      }
      if (typeof data42 == "number" && isFinite(data42)) {
        if (data42 > 9007199254740991 || isNaN(data42)) {
          const err112 = {
            instancePath: instancePath + "/limits.max_transitions",
            schemaPath: "#/properties/limits.max_transitions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err112];
          } else {
            vErrors.push(err112);
          }
          errors++;
        }
        if (data42 < 1 || isNaN(data42)) {
          const err113 = {
            instancePath: instancePath + "/limits.max_transitions",
            schemaPath: "#/properties/limits.max_transitions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err113];
          } else {
            vErrors.push(err113);
          }
          errors++;
        }
      }
    }
    if (data["poc.box_action"] !== undefined) {
      let data43 = data["poc.box_action"];
      if (typeof data43 !== "string" && data43 !== null) {
        const err114 = {
          instancePath: instancePath + "/poc.box_action",
          schemaPath: "#/properties/poc.box_action/type",
          keyword: "type",
          params: { type: schema31.properties["poc.box_action"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err114];
        } else {
          vErrors.push(err114);
        }
        errors++;
      }
      if (!(data43 === "checkin" || data43 === "stop" || data43 === "warn" || data43 === null)) {
        const err115 = {
          instancePath: instancePath + "/poc.box_action",
          schemaPath: "#/properties/poc.box_action/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["poc.box_action"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err115];
        } else {
          vErrors.push(err115);
        }
        errors++;
      }
    }
    if (data["poc.time_box"] !== undefined) {
      let data44 = data["poc.time_box"];
      const _errs114 = errors;
      let valid17 = false;
      let passing3 = null;
      const _errs115 = errors;
      if (typeof data44 === "string") {
        if (!pattern13.test(data44)) {
          const err116 = {
            instancePath: instancePath + "/poc.time_box",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err116];
          } else {
            vErrors.push(err116);
          }
          errors++;
        }
      } else {
        const err117 = {
          instancePath: instancePath + "/poc.time_box",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err117];
        } else {
          vErrors.push(err117);
        }
        errors++;
      }
      var _valid3 = _errs115 === errors;
      if (_valid3) {
        valid17 = true;
        passing3 = 0;
      }
      const _errs118 = errors;
      if (data44 !== null) {
        const err118 = {
          instancePath: instancePath + "/poc.time_box",
          schemaPath: "#/properties/poc.time_box/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err118];
        } else {
          vErrors.push(err118);
        }
        errors++;
      }
      var _valid3 = _errs118 === errors;
      if (_valid3 && valid17) {
        valid17 = false;
        passing3 = [passing3, 1];
      } else {
        if (_valid3) {
          valid17 = true;
          passing3 = 1;
        }
      }
      if (!valid17) {
        const err119 = {
          instancePath: instancePath + "/poc.time_box",
          schemaPath: "#/properties/poc.time_box/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing3 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err119];
        } else {
          vErrors.push(err119);
        }
        errors++;
      } else {
        errors = _errs114;
        if (vErrors !== null) {
          if (_errs114) {
            vErrors.length = _errs114;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["bug.needs_info.auto_close_after"] !== undefined) {
      let data45 = data["bug.needs_info.auto_close_after"];
      if (typeof data45 !== "string" && data45 !== null) {
        const err120 = {
          instancePath: instancePath + "/bug.needs_info.auto_close_after",
          schemaPath: "#/properties/bug.needs_info.auto_close_after/type",
          keyword: "type",
          params: { type: schema31.properties["bug.needs_info.auto_close_after"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err120];
        } else {
          vErrors.push(err120);
        }
        errors++;
      }
      if (typeof data45 === "string") {
        if (!pattern18.test(data45)) {
          const err121 = {
            instancePath: instancePath + "/bug.needs_info.auto_close_after",
            schemaPath: "#/properties/bug.needs_info.auto_close_after/pattern",
            keyword: "pattern",
            params: { pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
            message: 'must match pattern "' + "^(off|[0-9]+(ms|s|m|h|d|mo))$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err121];
          } else {
            vErrors.push(err121);
          }
          errors++;
        }
      }
    }
    if (data["intake.self_improvement.enabled"] !== undefined) {
      let data46 = data["intake.self_improvement.enabled"];
      if (typeof data46 !== "boolean" && data46 !== null) {
        const err122 = {
          instancePath: instancePath + "/intake.self_improvement.enabled",
          schemaPath: "#/properties/intake.self_improvement.enabled/type",
          keyword: "type",
          params: { type: schema31.properties["intake.self_improvement.enabled"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err122];
        } else {
          vErrors.push(err122);
        }
        errors++;
      }
    }
    if (data["project.intake.untrusted_comments"] !== undefined) {
      let data47 = data["project.intake.untrusted_comments"];
      if (typeof data47 !== "string" && data47 !== null) {
        const err123 = {
          instancePath: instancePath + "/project.intake.untrusted_comments",
          schemaPath: "#/properties/project.intake.untrusted_comments/type",
          keyword: "type",
          params: { type: schema31.properties["project.intake.untrusted_comments"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err123];
        } else {
          vErrors.push(err123);
        }
        errors++;
      }
      if (!(data47 === "quote_as_data" || data47 === "ignore" || data47 === null)) {
        const err124 = {
          instancePath: instancePath + "/project.intake.untrusted_comments",
          schemaPath: "#/properties/project.intake.untrusted_comments/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.intake.untrusted_comments"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err124];
        } else {
          vErrors.push(err124);
        }
        errors++;
      }
    }
    if (data["project.missing_credential.route"] !== undefined) {
      let data48 = data["project.missing_credential.route"];
      if (typeof data48 !== "string" && data48 !== null) {
        const err125 = {
          instancePath: instancePath + "/project.missing_credential.route",
          schemaPath: "#/properties/project.missing_credential.route/type",
          keyword: "type",
          params: { type: schema31.properties["project.missing_credential.route"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err125];
        } else {
          vErrors.push(err125);
        }
        errors++;
      }
      if (!(data48 === "human_step" || data48 === "request_credential" || data48 === null)) {
        const err126 = {
          instancePath: instancePath + "/project.missing_credential.route",
          schemaPath: "#/properties/project.missing_credential.route/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.missing_credential.route"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err126];
        } else {
          vErrors.push(err126);
        }
        errors++;
      }
    }
    if (data["project.release.on_partial"] !== undefined) {
      let data49 = data["project.release.on_partial"];
      if (typeof data49 !== "string" && data49 !== null) {
        const err127 = {
          instancePath: instancePath + "/project.release.on_partial",
          schemaPath: "#/properties/project.release.on_partial/type",
          keyword: "type",
          params: { type: schema31.properties["project.release.on_partial"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err127];
        } else {
          vErrors.push(err127);
        }
        errors++;
      }
      if (!(data49 === "complete_forward" || data49 === "compensate" || data49 === null)) {
        const err128 = {
          instancePath: instancePath + "/project.release.on_partial",
          schemaPath: "#/properties/project.release.on_partial/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.release.on_partial"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err128];
        } else {
          vErrors.push(err128);
        }
        errors++;
      }
    }
    if (data["project.incident.auto_rollback"] !== undefined) {
      let data50 = data["project.incident.auto_rollback"];
      if (typeof data50 !== "boolean" && data50 !== null) {
        const err129 = {
          instancePath: instancePath + "/project.incident.auto_rollback",
          schemaPath: "#/properties/project.incident.auto_rollback/type",
          keyword: "type",
          params: { type: schema31.properties["project.incident.auto_rollback"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err129];
        } else {
          vErrors.push(err129);
        }
        errors++;
      }
    }
    if (data["run.turns_per_history"] !== undefined) {
      let data51 = data["run.turns_per_history"];
      if (!(typeof data51 == "number" && !(data51 % 1) && !isNaN(data51) && isFinite(data51)) && data51 !== null) {
        const err130 = {
          instancePath: instancePath + "/run.turns_per_history",
          schemaPath: "#/properties/run.turns_per_history/type",
          keyword: "type",
          params: { type: schema31.properties["run.turns_per_history"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err130];
        } else {
          vErrors.push(err130);
        }
        errors++;
      }
      if (typeof data51 == "number" && isFinite(data51)) {
        if (data51 > 9007199254740991 || isNaN(data51)) {
          const err131 = {
            instancePath: instancePath + "/run.turns_per_history",
            schemaPath: "#/properties/run.turns_per_history/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err131];
          } else {
            vErrors.push(err131);
          }
          errors++;
        }
        if (data51 < 1 || isNaN(data51)) {
          const err132 = {
            instancePath: instancePath + "/run.turns_per_history",
            schemaPath: "#/properties/run.turns_per_history/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err132];
          } else {
            vErrors.push(err132);
          }
          errors++;
        }
      }
    }
    if (data["run.idle_sandbox_ttl"] !== undefined) {
      let data52 = data["run.idle_sandbox_ttl"];
      const _errs135 = errors;
      let valid19 = false;
      let passing4 = null;
      const _errs136 = errors;
      if (typeof data52 === "string") {
        if (!pattern13.test(data52)) {
          const err133 = {
            instancePath: instancePath + "/run.idle_sandbox_ttl",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err133];
          } else {
            vErrors.push(err133);
          }
          errors++;
        }
      } else {
        const err134 = {
          instancePath: instancePath + "/run.idle_sandbox_ttl",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err134];
        } else {
          vErrors.push(err134);
        }
        errors++;
      }
      var _valid4 = _errs136 === errors;
      if (_valid4) {
        valid19 = true;
        passing4 = 0;
      }
      const _errs139 = errors;
      if (data52 !== null) {
        const err135 = {
          instancePath: instancePath + "/run.idle_sandbox_ttl",
          schemaPath: "#/properties/run.idle_sandbox_ttl/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err135];
        } else {
          vErrors.push(err135);
        }
        errors++;
      }
      var _valid4 = _errs139 === errors;
      if (_valid4 && valid19) {
        valid19 = false;
        passing4 = [passing4, 1];
      } else {
        if (_valid4) {
          valid19 = true;
          passing4 = 1;
        }
      }
      if (!valid19) {
        const err136 = {
          instancePath: instancePath + "/run.idle_sandbox_ttl",
          schemaPath: "#/properties/run.idle_sandbox_ttl/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing4 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err136];
        } else {
          vErrors.push(err136);
        }
        errors++;
      } else {
        errors = _errs135;
        if (vErrors !== null) {
          if (_errs135) {
            vErrors.length = _errs135;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["run.max_recoveries"] !== undefined) {
      let data53 = data["run.max_recoveries"];
      if (!(typeof data53 == "number" && !(data53 % 1) && !isNaN(data53) && isFinite(data53)) && data53 !== null) {
        const err137 = {
          instancePath: instancePath + "/run.max_recoveries",
          schemaPath: "#/properties/run.max_recoveries/type",
          keyword: "type",
          params: { type: schema31.properties["run.max_recoveries"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err137];
        } else {
          vErrors.push(err137);
        }
        errors++;
      }
      if (typeof data53 == "number" && isFinite(data53)) {
        if (data53 > 9007199254740991 || isNaN(data53)) {
          const err138 = {
            instancePath: instancePath + "/run.max_recoveries",
            schemaPath: "#/properties/run.max_recoveries/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err138];
          } else {
            vErrors.push(err138);
          }
          errors++;
        }
        if (data53 < 0 || isNaN(data53)) {
          const err139 = {
            instancePath: instancePath + "/run.max_recoveries",
            schemaPath: "#/properties/run.max_recoveries/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err139];
          } else {
            vErrors.push(err139);
          }
          errors++;
        }
      }
    }
    if (data["run.on_backbone_unavailable"] !== undefined) {
      let data54 = data["run.on_backbone_unavailable"];
      if (typeof data54 !== "string" && data54 !== null) {
        const err140 = {
          instancePath: instancePath + "/run.on_backbone_unavailable",
          schemaPath: "#/properties/run.on_backbone_unavailable/type",
          keyword: "type",
          params: { type: schema31.properties["run.on_backbone_unavailable"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err140];
        } else {
          vErrors.push(err140);
        }
        errors++;
      }
      if (!(data54 === "continue_turn" || data54 === "pause_turn" || data54 === null)) {
        const err141 = {
          instancePath: instancePath + "/run.on_backbone_unavailable",
          schemaPath: "#/properties/run.on_backbone_unavailable/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["run.on_backbone_unavailable"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err141];
        } else {
          vErrors.push(err141);
        }
        errors++;
      }
    }
    if (data["item.history_soft_limit"] !== undefined) {
      let data55 = data["item.history_soft_limit"];
      if (!(typeof data55 == "number" && !(data55 % 1) && !isNaN(data55) && isFinite(data55)) && data55 !== null) {
        const err142 = {
          instancePath: instancePath + "/item.history_soft_limit",
          schemaPath: "#/properties/item.history_soft_limit/type",
          keyword: "type",
          params: { type: schema31.properties["item.history_soft_limit"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err142];
        } else {
          vErrors.push(err142);
        }
        errors++;
      }
      if (typeof data55 == "number" && isFinite(data55)) {
        if (data55 > 9007199254740991 || isNaN(data55)) {
          const err143 = {
            instancePath: instancePath + "/item.history_soft_limit",
            schemaPath: "#/properties/item.history_soft_limit/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err143];
          } else {
            vErrors.push(err143);
          }
          errors++;
        }
        if (data55 < 1 || isNaN(data55)) {
          const err144 = {
            instancePath: instancePath + "/item.history_soft_limit",
            schemaPath: "#/properties/item.history_soft_limit/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err144];
          } else {
            vErrors.push(err144);
          }
          errors++;
        }
      }
    }
    if (data["pack.runs.resume_policy"] !== undefined) {
      let data56 = data["pack.runs.resume_policy"];
      if (typeof data56 !== "string" && data56 !== null) {
        const err145 = {
          instancePath: instancePath + "/pack.runs.resume_policy",
          schemaPath: "#/properties/pack.runs.resume_policy/type",
          keyword: "type",
          params: { type: schema31.properties["pack.runs.resume_policy"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err145];
        } else {
          vErrors.push(err145);
        }
        errors++;
      }
      if (!(data56 === "resume_same_session" || data56 === "fresh_from_ledger" || data56 === null)) {
        const err146 = {
          instancePath: instancePath + "/pack.runs.resume_policy",
          schemaPath: "#/properties/pack.runs.resume_policy/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["pack.runs.resume_policy"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err146];
        } else {
          vErrors.push(err146);
        }
        errors++;
      }
    }
    if (data["channel.delivery"] !== undefined) {
      let data57 = data["channel.delivery"];
      if (typeof data57 !== "string" && data57 !== null) {
        const err147 = {
          instancePath: instancePath + "/channel.delivery",
          schemaPath: "#/properties/channel.delivery/type",
          keyword: "type",
          params: { type: schema31.properties["channel.delivery"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err147];
        } else {
          vErrors.push(err147);
        }
        errors++;
      }
      if (!(data57 === "turn_boundary" || data57 === null)) {
        const err148 = {
          instancePath: instancePath + "/channel.delivery",
          schemaPath: "#/properties/channel.delivery/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["channel.delivery"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err148];
        } else {
          vErrors.push(err148);
        }
        errors++;
      }
    }
    if (data.redirect_on_dead_addressee !== undefined) {
      let data58 = data.redirect_on_dead_addressee;
      if (typeof data58 !== "string" && data58 !== null) {
        const err149 = {
          instancePath: instancePath + "/redirect_on_dead_addressee",
          schemaPath: "#/properties/redirect_on_dead_addressee/type",
          keyword: "type",
          params: { type: schema31.properties.redirect_on_dead_addressee.type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err149];
        } else {
          vErrors.push(err149);
        }
        errors++;
      }
      if (!(data58 === "role" || data58 === "hold" || data58 === "bounce" || data58 === null)) {
        const err150 = {
          instancePath: instancePath + "/redirect_on_dead_addressee",
          schemaPath: "#/properties/redirect_on_dead_addressee/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.redirect_on_dead_addressee.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err150];
        } else {
          vErrors.push(err150);
        }
        errors++;
      }
    }
    if (data["channel.ask_deadline"] !== undefined) {
      let data59 = data["channel.ask_deadline"];
      const _errs154 = errors;
      let valid21 = false;
      let passing5 = null;
      const _errs155 = errors;
      if (typeof data59 === "string") {
        if (!pattern13.test(data59)) {
          const err151 = {
            instancePath: instancePath + "/channel.ask_deadline",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err151];
          } else {
            vErrors.push(err151);
          }
          errors++;
        }
      } else {
        const err152 = {
          instancePath: instancePath + "/channel.ask_deadline",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err152];
        } else {
          vErrors.push(err152);
        }
        errors++;
      }
      var _valid5 = _errs155 === errors;
      if (_valid5) {
        valid21 = true;
        passing5 = 0;
      }
      const _errs158 = errors;
      if (data59 !== null) {
        const err153 = {
          instancePath: instancePath + "/channel.ask_deadline",
          schemaPath: "#/properties/channel.ask_deadline/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err153];
        } else {
          vErrors.push(err153);
        }
        errors++;
      }
      var _valid5 = _errs158 === errors;
      if (_valid5 && valid21) {
        valid21 = false;
        passing5 = [passing5, 1];
      } else {
        if (_valid5) {
          valid21 = true;
          passing5 = 1;
        }
      }
      if (!valid21) {
        const err154 = {
          instancePath: instancePath + "/channel.ask_deadline",
          schemaPath: "#/properties/channel.ask_deadline/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing5 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err154];
        } else {
          vErrors.push(err154);
        }
        errors++;
      } else {
        errors = _errs154;
        if (vErrors !== null) {
          if (_errs154) {
            vErrors.length = _errs154;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["channel.spawn_on_ask"] !== undefined) {
      let data60 = data["channel.spawn_on_ask"];
      if (!Array.isArray(data60) && data60 !== null) {
        const err155 = {
          instancePath: instancePath + "/channel.spawn_on_ask",
          schemaPath: "#/properties/channel.spawn_on_ask/type",
          keyword: "type",
          params: { type: schema31.properties["channel.spawn_on_ask"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err155];
        } else {
          vErrors.push(err155);
        }
        errors++;
      }
      if (Array.isArray(data60)) {
        const len1 = data60.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data61 = data60[i1];
          if (typeof data61 === "string") {
            if (!pattern12.test(data61)) {
              const err156 = {
                instancePath: instancePath + "/channel.spawn_on_ask/" + i1,
                schemaPath: "#/properties/channel.spawn_on_ask/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err156];
              } else {
                vErrors.push(err156);
              }
              errors++;
            }
          } else {
            const err157 = {
              instancePath: instancePath + "/channel.spawn_on_ask/" + i1,
              schemaPath: "#/properties/channel.spawn_on_ask/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err157];
            } else {
              vErrors.push(err157);
            }
            errors++;
          }
        }
        let i2 = data60.length;
        let j0;
        if (i2 > 1) {
          const indices0 = {};
          for (; i2--; ) {
            let item0 = data60[i2];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err158 = {
                instancePath: instancePath + "/channel.spawn_on_ask",
                schemaPath: "#/properties/channel.spawn_on_ask/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i2, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err158];
              } else {
                vErrors.push(err158);
              }
              errors++;
              break;
            }
            indices0[item0] = i2;
          }
        }
      }
    }
    if (data["project.channel.steer_from_roles"] !== undefined) {
      let data62 = data["project.channel.steer_from_roles"];
      if (!Array.isArray(data62) && data62 !== null) {
        const err159 = {
          instancePath: instancePath + "/project.channel.steer_from_roles",
          schemaPath: "#/properties/project.channel.steer_from_roles/type",
          keyword: "type",
          params: { type: schema31.properties["project.channel.steer_from_roles"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err159];
        } else {
          vErrors.push(err159);
        }
        errors++;
      }
      if (Array.isArray(data62)) {
        const len2 = data62.length;
        for (let i3 = 0; i3 < len2; i3++) {
          let data63 = data62[i3];
          if (typeof data63 === "string") {
            if (!pattern12.test(data63)) {
              const err160 = {
                instancePath: instancePath + "/project.channel.steer_from_roles/" + i3,
                schemaPath: "#/properties/project.channel.steer_from_roles/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err160];
              } else {
                vErrors.push(err160);
              }
              errors++;
            }
          } else {
            const err161 = {
              instancePath: instancePath + "/project.channel.steer_from_roles/" + i3,
              schemaPath: "#/properties/project.channel.steer_from_roles/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err161];
            } else {
              vErrors.push(err161);
            }
            errors++;
          }
        }
        let i4 = data62.length;
        let j1;
        if (i4 > 1) {
          const indices1 = {};
          for (; i4--; ) {
            let item1 = data62[i4];
            if (typeof item1 !== "string") {
              continue;
            }
            if (typeof indices1[item1] == "number") {
              j1 = indices1[item1];
              const err162 = {
                instancePath: instancePath + "/project.channel.steer_from_roles",
                schemaPath: "#/properties/project.channel.steer_from_roles/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i4, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err162];
              } else {
                vErrors.push(err162);
              }
              errors++;
              break;
            }
            indices1[item1] = i4;
          }
        }
      }
    }
    if (data["project.steer.verify"] !== undefined) {
      let data64 = data["project.steer.verify"];
      if (typeof data64 !== "string" && data64 !== null) {
        const err163 = {
          instancePath: instancePath + "/project.steer.verify",
          schemaPath: "#/properties/project.steer.verify/type",
          keyword: "type",
          params: { type: schema31.properties["project.steer.verify"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err163];
        } else {
          vErrors.push(err163);
        }
        errors++;
      }
      if (!(data64 === "off" || data64 === "on" || data64 === null)) {
        const err164 = {
          instancePath: instancePath + "/project.steer.verify",
          schemaPath: "#/properties/project.steer.verify/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.steer.verify"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err164];
        } else {
          vErrors.push(err164);
        }
        errors++;
      }
    }
    if (data["project.steer.on_violation"] !== undefined) {
      let data65 = data["project.steer.on_violation"];
      if (typeof data65 !== "string" && data65 !== null) {
        const err165 = {
          instancePath: instancePath + "/project.steer.on_violation",
          schemaPath: "#/properties/project.steer.on_violation/type",
          keyword: "type",
          params: { type: schema31.properties["project.steer.on_violation"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err165];
        } else {
          vErrors.push(err165);
        }
        errors++;
      }
      if (!(data65 === "pause_and_ask" || data65 === "urgent_stop" || data65 === null)) {
        const err166 = {
          instancePath: instancePath + "/project.steer.on_violation",
          schemaPath: "#/properties/project.steer.on_violation/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.steer.on_violation"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err166];
        } else {
          vErrors.push(err166);
        }
        errors++;
      }
    }
    if (data["user.attach.default_mode"] !== undefined) {
      let data66 = data["user.attach.default_mode"];
      if (typeof data66 !== "string" && data66 !== null) {
        const err167 = {
          instancePath: instancePath + "/user.attach.default_mode",
          schemaPath: "#/properties/user.attach.default_mode/type",
          keyword: "type",
          params: { type: schema31.properties["user.attach.default_mode"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err167];
        } else {
          vErrors.push(err167);
        }
        errors++;
      }
      if (!(data66 === "read_only" || data66 === "interactive" || data66 === null)) {
        const err168 = {
          instancePath: instancePath + "/user.attach.default_mode",
          schemaPath: "#/properties/user.attach.default_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["user.attach.default_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err168];
        } else {
          vErrors.push(err168);
        }
        errors++;
      }
    }
    if (data["project.attach.interactive_allowed"] !== undefined) {
      let data67 = data["project.attach.interactive_allowed"];
      if (typeof data67 !== "boolean" && data67 !== null) {
        const err169 = {
          instancePath: instancePath + "/project.attach.interactive_allowed",
          schemaPath: "#/properties/project.attach.interactive_allowed/type",
          keyword: "type",
          params: { type: schema31.properties["project.attach.interactive_allowed"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err169];
        } else {
          vErrors.push(err169);
        }
        errors++;
      }
    }
    if (data["machine.attach.transport"] !== undefined) {
      let data68 = data["machine.attach.transport"];
      if (typeof data68 !== "string" && data68 !== null) {
        const err170 = {
          instancePath: instancePath + "/machine.attach.transport",
          schemaPath: "#/properties/machine.attach.transport/type",
          keyword: "type",
          params: { type: schema31.properties["machine.attach.transport"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err170];
        } else {
          vErrors.push(err170);
        }
        errors++;
      }
      if (!(data68 === "local" || data68 === "ssh_tailscale" || data68 === null)) {
        const err171 = {
          instancePath: instancePath + "/machine.attach.transport",
          schemaPath: "#/properties/machine.attach.transport/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["machine.attach.transport"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err171];
        } else {
          vErrors.push(err171);
        }
        errors++;
      }
    }
    if (data["user.communication.steer_confirm"] !== undefined) {
      let data69 = data["user.communication.steer_confirm"];
      if (typeof data69 !== "string" && data69 !== null) {
        const err172 = {
          instancePath: instancePath + "/user.communication.steer_confirm",
          schemaPath: "#/properties/user.communication.steer_confirm/type",
          keyword: "type",
          params: { type: schema31.properties["user.communication.steer_confirm"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err172];
        } else {
          vErrors.push(err172);
        }
        errors++;
      }
      if (!(data69 === "always" || data69 === "if_ambiguous" || data69 === null)) {
        const err173 = {
          instancePath: instancePath + "/user.communication.steer_confirm",
          schemaPath: "#/properties/user.communication.steer_confirm/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["user.communication.steer_confirm"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err173];
        } else {
          vErrors.push(err173);
        }
        errors++;
      }
    }
    if (data["communicator.live_checkin"] !== undefined) {
      let data70 = data["communicator.live_checkin"];
      if (typeof data70 !== "string" && data70 !== null) {
        const err174 = {
          instancePath: instancePath + "/communicator.live_checkin",
          schemaPath: "#/properties/communicator.live_checkin/type",
          keyword: "type",
          params: { type: schema31.properties["communicator.live_checkin"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err174];
        } else {
          vErrors.push(err174);
        }
        errors++;
      }
      if (!(data70 === "on" || data70 === "off" || data70 === null)) {
        const err175 = {
          instancePath: instancePath + "/communicator.live_checkin",
          schemaPath: "#/properties/communicator.live_checkin/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["communicator.live_checkin"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err175];
        } else {
          vErrors.push(err175);
        }
        errors++;
      }
    }
    if (data["spend.warn_thresholds"] !== undefined) {
      let data71 = data["spend.warn_thresholds"];
      if (!Array.isArray(data71) && data71 !== null) {
        const err176 = {
          instancePath: instancePath + "/spend.warn_thresholds",
          schemaPath: "#/properties/spend.warn_thresholds/type",
          keyword: "type",
          params: { type: schema31.properties["spend.warn_thresholds"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err176];
        } else {
          vErrors.push(err176);
        }
        errors++;
      }
      if (Array.isArray(data71)) {
        const len3 = data71.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data72 = data71[i5];
          if (typeof data72 == "number" && isFinite(data72)) {
            if (data72 < 0 || isNaN(data72)) {
              const err177 = {
                instancePath: instancePath + "/spend.warn_thresholds/" + i5,
                schemaPath: "#/properties/spend.warn_thresholds/items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err177];
              } else {
                vErrors.push(err177);
              }
              errors++;
            }
          } else {
            const err178 = {
              instancePath: instancePath + "/spend.warn_thresholds/" + i5,
              schemaPath: "#/properties/spend.warn_thresholds/items/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err178];
            } else {
              vErrors.push(err178);
            }
            errors++;
          }
        }
      }
    }
    if (data["spend.hard_cap"] !== undefined) {
      let data73 = data["spend.hard_cap"];
      const _errs187 = errors;
      let valid31 = false;
      let passing6 = null;
      const _errs188 = errors;
      if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
        const tag0 = data73.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "off") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err179 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err179];
                } else {
                  vErrors.push(err179);
                }
                errors++;
              }
              for (const key13 in data73) {
                if (!(key13 === "variant")) {
                  const err180 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key13 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err180];
                  } else {
                    vErrors.push(err180);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("off" !== data73.variant) {
                  const err181 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "off" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err181];
                  } else {
                    vErrors.push(err181);
                  }
                  errors++;
                }
              }
            } else {
              const err182 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/0/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err182];
              } else {
                vErrors.push(err182);
              }
              errors++;
            }
            var props0 = true;
          } else if (tag0 === "money") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err183 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err183];
                } else {
                  vErrors.push(err183);
                }
                errors++;
              }
              if (data73.limit === undefined) {
                const err184 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "limit" },
                  message: "must have required property '" + "limit" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err184];
                } else {
                  vErrors.push(err184);
                }
                errors++;
              }
              for (const key14 in data73) {
                if (!(key14 === "variant" || key14 === "limit")) {
                  const err185 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key14 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err185];
                  } else {
                    vErrors.push(err185);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("money" !== data73.variant) {
                  const err186 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "money" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err186];
                  } else {
                    vErrors.push(err186);
                  }
                  errors++;
                }
              }
              if (data73.limit !== undefined) {
                let data76 = data73.limit;
                if (data76 && typeof data76 == "object" && !Array.isArray(data76)) {
                  if (data76.amount === undefined) {
                    const err187 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "urn:factory:common:Money:1/required",
                      keyword: "required",
                      params: { missingProperty: "amount" },
                      message: "must have required property '" + "amount" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err187];
                    } else {
                      vErrors.push(err187);
                    }
                    errors++;
                  }
                  if (data76.currency === undefined) {
                    const err188 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "urn:factory:common:Money:1/required",
                      keyword: "required",
                      params: { missingProperty: "currency" },
                      message: "must have required property '" + "currency" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err188];
                    } else {
                      vErrors.push(err188);
                    }
                    errors++;
                  }
                  for (const key15 in data76) {
                    if (!(key15 === "amount" || key15 === "currency")) {
                      const err189 = {
                        instancePath: instancePath + "/spend.hard_cap/limit",
                        schemaPath: "urn:factory:common:Money:1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key15 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err189];
                      } else {
                        vErrors.push(err189);
                      }
                      errors++;
                    }
                  }
                  if (data76.amount !== undefined) {
                    let data77 = data76.amount;
                    if (typeof data77 === "string") {
                      if (!pattern23.test(data77)) {
                        const err190 = {
                          instancePath: instancePath + "/spend.hard_cap/limit/amount",
                          schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                          keyword: "pattern",
                          params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                          message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err190];
                        } else {
                          vErrors.push(err190);
                        }
                        errors++;
                      }
                    } else {
                      const err191 = {
                        instancePath: instancePath + "/spend.hard_cap/limit/amount",
                        schemaPath: "urn:factory:common:Money:1/properties/amount/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err191];
                      } else {
                        vErrors.push(err191);
                      }
                      errors++;
                    }
                  }
                  if (data76.currency !== undefined) {
                    let data78 = data76.currency;
                    if (typeof data78 === "string") {
                      if (func2(data78) < 1) {
                        const err192 = {
                          instancePath: instancePath + "/spend.hard_cap/limit/currency",
                          schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
                          keyword: "minLength",
                          params: { limit: 1 },
                          message: "must NOT have fewer than 1 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err192];
                        } else {
                          vErrors.push(err192);
                        }
                        errors++;
                      }
                    } else {
                      const err193 = {
                        instancePath: instancePath + "/spend.hard_cap/limit/currency",
                        schemaPath: "urn:factory:common:Money:1/properties/currency/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err193];
                      } else {
                        vErrors.push(err193);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err194 = {
                    instancePath: instancePath + "/spend.hard_cap/limit",
                    schemaPath: "urn:factory:common:Money:1/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err194];
                  } else {
                    vErrors.push(err194);
                  }
                  errors++;
                }
              }
            } else {
              const err195 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err195];
              } else {
                vErrors.push(err195);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else if (tag0 === "tokens") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err196 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err196];
                } else {
                  vErrors.push(err196);
                }
                errors++;
              }
              if (data73.limit === undefined) {
                const err197 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "limit" },
                  message: "must have required property '" + "limit" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err197];
                } else {
                  vErrors.push(err197);
                }
                errors++;
              }
              for (const key16 in data73) {
                if (!(key16 === "variant" || key16 === "limit")) {
                  const err198 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key16 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err198];
                  } else {
                    vErrors.push(err198);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("tokens" !== data73.variant) {
                  const err199 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "tokens" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err199];
                  } else {
                    vErrors.push(err199);
                  }
                  errors++;
                }
              }
              if (data73.limit !== undefined) {
                let data80 = data73.limit;
                if (!(typeof data80 == "number" && !(data80 % 1) && !isNaN(data80) && isFinite(data80))) {
                  const err200 = {
                    instancePath: instancePath + "/spend.hard_cap/limit",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/properties/limit/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err200];
                  } else {
                    vErrors.push(err200);
                  }
                  errors++;
                }
                if (typeof data80 == "number" && isFinite(data80)) {
                  if (data80 > 9007199254740991 || isNaN(data80)) {
                    const err201 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/properties/limit/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err201];
                    } else {
                      vErrors.push(err201);
                    }
                    errors++;
                  }
                  if (data80 < 1 || isNaN(data80)) {
                    const err202 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/properties/limit/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err202];
                    } else {
                      vErrors.push(err202);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err203 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/0/oneOf/2/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err203];
              } else {
                vErrors.push(err203);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err204 = {
              instancePath: instancePath + "/spend.hard_cap",
              schemaPath: "#/properties/spend.hard_cap/oneOf/0/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
            };
            if (vErrors === null) {
              vErrors = [err204];
            } else {
              vErrors.push(err204);
            }
            errors++;
          }
        } else {
          const err205 = {
            instancePath: instancePath + "/spend.hard_cap",
            schemaPath: "#/properties/spend.hard_cap/oneOf/0/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
          };
          if (vErrors === null) {
            vErrors = [err205];
          } else {
            vErrors.push(err205);
          }
          errors++;
        }
      } else {
        const err206 = {
          instancePath: instancePath + "/spend.hard_cap",
          schemaPath: "#/properties/spend.hard_cap/oneOf/0/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err206];
        } else {
          vErrors.push(err206);
        }
        errors++;
      }
      var _valid6 = _errs188 === errors;
      if (_valid6) {
        valid31 = true;
        passing6 = 0;
      }
      const _errs213 = errors;
      if (data73 !== null) {
        const err207 = {
          instancePath: instancePath + "/spend.hard_cap",
          schemaPath: "#/properties/spend.hard_cap/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err207];
        } else {
          vErrors.push(err207);
        }
        errors++;
      }
      var _valid6 = _errs213 === errors;
      if (_valid6 && valid31) {
        valid31 = false;
        passing6 = [passing6, 1];
      } else {
        if (_valid6) {
          valid31 = true;
          passing6 = 1;
        }
      }
      if (!valid31) {
        const err208 = {
          instancePath: instancePath + "/spend.hard_cap",
          schemaPath: "#/properties/spend.hard_cap/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing6 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err208];
        } else {
          vErrors.push(err208);
        }
        errors++;
      } else {
        errors = _errs187;
        if (vErrors !== null) {
          if (_errs187) {
            vErrors.length = _errs187;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["session.skills"] !== undefined) {
      let data81 = data["session.skills"];
      if (!Array.isArray(data81) && data81 !== null) {
        const err209 = {
          instancePath: instancePath + "/session.skills",
          schemaPath: "#/properties/session.skills/type",
          keyword: "type",
          params: { type: schema31.properties["session.skills"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err209];
        } else {
          vErrors.push(err209);
        }
        errors++;
      }
      if (Array.isArray(data81)) {
        const len4 = data81.length;
        for (let i6 = 0; i6 < len4; i6++) {
          let data82 = data81[i6];
          if (typeof data82 === "string") {
            if (!pattern4.test(data82)) {
              const err210 = {
                instancePath: instancePath + "/session.skills/" + i6,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err210];
              } else {
                vErrors.push(err210);
              }
              errors++;
            }
          } else {
            const err211 = {
              instancePath: instancePath + "/session.skills/" + i6,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err211];
            } else {
              vErrors.push(err211);
            }
            errors++;
          }
        }
        let i7 = data81.length;
        let j2;
        if (i7 > 1) {
          outer0: for (; i7--; ) {
            for (j2 = i7; j2--; ) {
              if (func0(data81[i7], data81[j2])) {
                const err212 = {
                  instancePath: instancePath + "/session.skills",
                  schemaPath: "#/properties/session.skills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i7, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i7 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err212];
                } else {
                  vErrors.push(err212);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      }
    }
    if (data["session.tools"] !== undefined) {
      let data83 = data["session.tools"];
      if (!Array.isArray(data83) && data83 !== null) {
        const err213 = {
          instancePath: instancePath + "/session.tools",
          schemaPath: "#/properties/session.tools/type",
          keyword: "type",
          params: { type: schema31.properties["session.tools"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err213];
        } else {
          vErrors.push(err213);
        }
        errors++;
      }
      if (Array.isArray(data83)) {
        const len5 = data83.length;
        for (let i8 = 0; i8 < len5; i8++) {
          let data84 = data83[i8];
          if (typeof data84 === "string") {
            if (!pattern25.test(data84)) {
              const err214 = {
                instancePath: instancePath + "/session.tools/" + i8,
                schemaPath: "#/properties/session.tools/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err214];
              } else {
                vErrors.push(err214);
              }
              errors++;
            }
          } else {
            const err215 = {
              instancePath: instancePath + "/session.tools/" + i8,
              schemaPath: "#/properties/session.tools/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err215];
            } else {
              vErrors.push(err215);
            }
            errors++;
          }
        }
        let i9 = data83.length;
        let j3;
        if (i9 > 1) {
          const indices2 = {};
          for (; i9--; ) {
            let item2 = data83[i9];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j3 = indices2[item2];
              const err216 = {
                instancePath: instancePath + "/session.tools",
                schemaPath: "#/properties/session.tools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i9, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i9 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err216];
              } else {
                vErrors.push(err216);
              }
              errors++;
              break;
            }
            indices2[item2] = i9;
          }
        }
      }
    }
    if (data["check_in.triggers"] !== undefined) {
      let data85 = data["check_in.triggers"];
      if (!(data85 && typeof data85 == "object" && !Array.isArray(data85)) && data85 !== null) {
        const err217 = {
          instancePath: instancePath + "/check_in.triggers",
          schemaPath: "#/properties/check_in.triggers/type",
          keyword: "type",
          params: { type: schema31.properties["check_in.triggers"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err217];
        } else {
          vErrors.push(err217);
        }
        errors++;
      }
      if (data85 && typeof data85 == "object" && !Array.isArray(data85)) {
        if (data85.every_turns === undefined) {
          const err218 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "every_turns" },
            message: "must have required property '" + "every_turns" + "'",
          };
          if (vErrors === null) {
            vErrors = [err218];
          } else {
            vErrors.push(err218);
          }
          errors++;
        }
        if (data85.every_minutes === undefined) {
          const err219 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "every_minutes" },
            message: "must have required property '" + "every_minutes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err219];
          } else {
            vErrors.push(err219);
          }
          errors++;
        }
        if (data85.same_failure_repeats === undefined) {
          const err220 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "same_failure_repeats" },
            message: "must have required property '" + "same_failure_repeats" + "'",
          };
          if (vErrors === null) {
            vErrors = [err220];
          } else {
            vErrors.push(err220);
          }
          errors++;
        }
        if (data85.spend_fraction === undefined) {
          const err221 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "spend_fraction" },
            message: "must have required property '" + "spend_fraction" + "'",
          };
          if (vErrors === null) {
            vErrors = [err221];
          } else {
            vErrors.push(err221);
          }
          errors++;
        }
        for (const key17 in data85) {
          if (
            !(
              key17 === "every_turns" ||
              key17 === "every_minutes" ||
              key17 === "same_failure_repeats" ||
              key17 === "spend_fraction"
            )
          ) {
            const err222 = {
              instancePath: instancePath + "/check_in.triggers",
              schemaPath: "#/properties/check_in.triggers/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key17 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err222];
            } else {
              vErrors.push(err222);
            }
            errors++;
          }
        }
        if (data85.every_turns !== undefined) {
          let data86 = data85.every_turns;
          if (!(typeof data86 == "number" && !(data86 % 1) && !isNaN(data86) && isFinite(data86))) {
            const err223 = {
              instancePath: instancePath + "/check_in.triggers/every_turns",
              schemaPath: "#/properties/check_in.triggers/properties/every_turns/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
          if (typeof data86 == "number" && isFinite(data86)) {
            if (data86 > 9007199254740991 || isNaN(data86)) {
              const err224 = {
                instancePath: instancePath + "/check_in.triggers/every_turns",
                schemaPath: "#/properties/check_in.triggers/properties/every_turns/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err224];
              } else {
                vErrors.push(err224);
              }
              errors++;
            }
            if (data86 < 1 || isNaN(data86)) {
              const err225 = {
                instancePath: instancePath + "/check_in.triggers/every_turns",
                schemaPath: "#/properties/check_in.triggers/properties/every_turns/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err225];
              } else {
                vErrors.push(err225);
              }
              errors++;
            }
          }
        }
        if (data85.every_minutes !== undefined) {
          let data87 = data85.every_minutes;
          if (!(typeof data87 == "number" && !(data87 % 1) && !isNaN(data87) && isFinite(data87))) {
            const err226 = {
              instancePath: instancePath + "/check_in.triggers/every_minutes",
              schemaPath: "#/properties/check_in.triggers/properties/every_minutes/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err226];
            } else {
              vErrors.push(err226);
            }
            errors++;
          }
          if (typeof data87 == "number" && isFinite(data87)) {
            if (data87 > 9007199254740991 || isNaN(data87)) {
              const err227 = {
                instancePath: instancePath + "/check_in.triggers/every_minutes",
                schemaPath: "#/properties/check_in.triggers/properties/every_minutes/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err227];
              } else {
                vErrors.push(err227);
              }
              errors++;
            }
            if (data87 < 1 || isNaN(data87)) {
              const err228 = {
                instancePath: instancePath + "/check_in.triggers/every_minutes",
                schemaPath: "#/properties/check_in.triggers/properties/every_minutes/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err228];
              } else {
                vErrors.push(err228);
              }
              errors++;
            }
          }
        }
        if (data85.same_failure_repeats !== undefined) {
          let data88 = data85.same_failure_repeats;
          if (!(typeof data88 == "number" && !(data88 % 1) && !isNaN(data88) && isFinite(data88))) {
            const err229 = {
              instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
              schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err229];
            } else {
              vErrors.push(err229);
            }
            errors++;
          }
          if (typeof data88 == "number" && isFinite(data88)) {
            if (data88 > 9007199254740991 || isNaN(data88)) {
              const err230 = {
                instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
                schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err230];
              } else {
                vErrors.push(err230);
              }
              errors++;
            }
            if (data88 < 1 || isNaN(data88)) {
              const err231 = {
                instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
                schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err231];
              } else {
                vErrors.push(err231);
              }
              errors++;
            }
          }
        }
        if (data85.spend_fraction !== undefined) {
          let data89 = data85.spend_fraction;
          if (typeof data89 == "number" && isFinite(data89)) {
            if (data89 < 0 || isNaN(data89)) {
              const err232 = {
                instancePath: instancePath + "/check_in.triggers/spend_fraction",
                schemaPath: "#/properties/check_in.triggers/properties/spend_fraction/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err232];
              } else {
                vErrors.push(err232);
              }
              errors++;
            }
          } else {
            const err233 = {
              instancePath: instancePath + "/check_in.triggers/spend_fraction",
              schemaPath: "#/properties/check_in.triggers/properties/spend_fraction/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err233];
            } else {
              vErrors.push(err233);
            }
            errors++;
          }
        }
      }
    }
    if (data["human_step.remind_schedule"] !== undefined) {
      let data90 = data["human_step.remind_schedule"];
      const _errs236 = errors;
      let valid49 = false;
      let passing7 = null;
      const _errs237 = errors;
      if (
        !validate21(data90, {
          instancePath: instancePath + "/human_step.remind_schedule",
          parentData: data,
          parentDataProperty: "human_step.remind_schedule",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
      }
      var _valid7 = _errs237 === errors;
      if (_valid7) {
        valid49 = true;
        passing7 = 0;
      }
      const _errs238 = errors;
      if (data90 !== null) {
        const err234 = {
          instancePath: instancePath + "/human_step.remind_schedule",
          schemaPath: "#/properties/human_step.remind_schedule/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err234];
        } else {
          vErrors.push(err234);
        }
        errors++;
      }
      var _valid7 = _errs238 === errors;
      if (_valid7 && valid49) {
        valid49 = false;
        passing7 = [passing7, 1];
      } else {
        if (_valid7) {
          valid49 = true;
          passing7 = 1;
        }
      }
      if (!valid49) {
        const err235 = {
          instancePath: instancePath + "/human_step.remind_schedule",
          schemaPath: "#/properties/human_step.remind_schedule/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing7 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err235];
        } else {
          vErrors.push(err235);
        }
        errors++;
      } else {
        errors = _errs236;
        if (vErrors !== null) {
          if (_errs236) {
            vErrors.length = _errs236;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["machine.providers.claude.cli_version"] !== undefined) {
      let data91 = data["machine.providers.claude.cli_version"];
      if (typeof data91 !== "string" && data91 !== null) {
        const err236 = {
          instancePath: instancePath + "/machine.providers.claude.cli_version",
          schemaPath: "#/properties/machine.providers.claude.cli_version/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.claude.cli_version"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err236];
        } else {
          vErrors.push(err236);
        }
        errors++;
      }
      if (typeof data91 === "string") {
        if (!pattern27.test(data91)) {
          const err237 = {
            instancePath: instancePath + "/machine.providers.claude.cli_version",
            schemaPath: "#/properties/machine.providers.claude.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err237];
          } else {
            vErrors.push(err237);
          }
          errors++;
        }
      }
    }
    if (data["machine.providers.codex.cli_version"] !== undefined) {
      let data92 = data["machine.providers.codex.cli_version"];
      if (typeof data92 !== "string" && data92 !== null) {
        const err238 = {
          instancePath: instancePath + "/machine.providers.codex.cli_version",
          schemaPath: "#/properties/machine.providers.codex.cli_version/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.codex.cli_version"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err238];
        } else {
          vErrors.push(err238);
        }
        errors++;
      }
      if (typeof data92 === "string") {
        if (!pattern27.test(data92)) {
          const err239 = {
            instancePath: instancePath + "/machine.providers.codex.cli_version",
            schemaPath: "#/properties/machine.providers.codex.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err239];
          } else {
            vErrors.push(err239);
          }
          errors++;
        }
      }
    }
    if (data["machine.providers.agy.cli_version"] !== undefined) {
      let data93 = data["machine.providers.agy.cli_version"];
      if (typeof data93 !== "string" && data93 !== null) {
        const err240 = {
          instancePath: instancePath + "/machine.providers.agy.cli_version",
          schemaPath: "#/properties/machine.providers.agy.cli_version/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.agy.cli_version"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err240];
        } else {
          vErrors.push(err240);
        }
        errors++;
      }
      if (typeof data93 === "string") {
        if (!pattern27.test(data93)) {
          const err241 = {
            instancePath: instancePath + "/machine.providers.agy.cli_version",
            schemaPath: "#/properties/machine.providers.agy.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err241];
          } else {
            vErrors.push(err241);
          }
          errors++;
        }
      }
    }
    if (data["machine.providers.claude.self_test"] !== undefined) {
      let data94 = data["machine.providers.claude.self_test"];
      if (typeof data94 !== "string" && data94 !== null) {
        const err242 = {
          instancePath: instancePath + "/machine.providers.claude.self_test",
          schemaPath: "#/properties/machine.providers.claude.self_test/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.claude.self_test"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err242];
        } else {
          vErrors.push(err242);
        }
        errors++;
      }
      if (!(data94 === "on_start" || data94 === "on_version_change" || data94 === null)) {
        const err243 = {
          instancePath: instancePath + "/machine.providers.claude.self_test",
          schemaPath: "#/properties/machine.providers.claude.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["machine.providers.claude.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err243];
        } else {
          vErrors.push(err243);
        }
        errors++;
      }
    }
    if (data["machine.providers.codex.self_test"] !== undefined) {
      let data95 = data["machine.providers.codex.self_test"];
      if (typeof data95 !== "string" && data95 !== null) {
        const err244 = {
          instancePath: instancePath + "/machine.providers.codex.self_test",
          schemaPath: "#/properties/machine.providers.codex.self_test/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.codex.self_test"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err244];
        } else {
          vErrors.push(err244);
        }
        errors++;
      }
      if (!(data95 === "on_start" || data95 === "on_version_change" || data95 === null)) {
        const err245 = {
          instancePath: instancePath + "/machine.providers.codex.self_test",
          schemaPath: "#/properties/machine.providers.codex.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["machine.providers.codex.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err245];
        } else {
          vErrors.push(err245);
        }
        errors++;
      }
    }
    if (data["machine.providers.agy.self_test"] !== undefined) {
      let data96 = data["machine.providers.agy.self_test"];
      if (typeof data96 !== "string" && data96 !== null) {
        const err246 = {
          instancePath: instancePath + "/machine.providers.agy.self_test",
          schemaPath: "#/properties/machine.providers.agy.self_test/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.agy.self_test"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err246];
        } else {
          vErrors.push(err246);
        }
        errors++;
      }
      if (!(data96 === "on_start" || data96 === "on_version_change" || data96 === null)) {
        const err247 = {
          instancePath: instancePath + "/machine.providers.agy.self_test",
          schemaPath: "#/properties/machine.providers.agy.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["machine.providers.agy.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err247];
        } else {
          vErrors.push(err247);
        }
        errors++;
      }
    }
    if (data["machine.providers.claude"] !== undefined) {
      let data97 = data["machine.providers.claude"];
      if (!(data97 && typeof data97 == "object" && !Array.isArray(data97)) && data97 !== null) {
        const err248 = {
          instancePath: instancePath + "/machine.providers.claude",
          schemaPath: "#/properties/machine.providers.claude/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.claude"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err248];
        } else {
          vErrors.push(err248);
        }
        errors++;
      }
      if (data97 && typeof data97 == "object" && !Array.isArray(data97)) {
        if (data97.adapter === undefined) {
          const err249 = {
            instancePath: instancePath + "/machine.providers.claude",
            schemaPath: "#/properties/machine.providers.claude/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err249];
          } else {
            vErrors.push(err249);
          }
          errors++;
        }
        if (data97.image === undefined) {
          const err250 = {
            instancePath: instancePath + "/machine.providers.claude",
            schemaPath: "#/properties/machine.providers.claude/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err250];
          } else {
            vErrors.push(err250);
          }
          errors++;
        }
        for (const key18 in data97) {
          if (!(key18 === "adapter" || key18 === "image")) {
            const err251 = {
              instancePath: instancePath + "/machine.providers.claude",
              schemaPath: "#/properties/machine.providers.claude/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key18 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err251];
            } else {
              vErrors.push(err251);
            }
            errors++;
          }
        }
        if (data97.adapter !== undefined) {
          let data98 = data97.adapter;
          if (typeof data98 === "string") {
            if (!pattern12.test(data98)) {
              const err252 = {
                instancePath: instancePath + "/machine.providers.claude/adapter",
                schemaPath: "#/properties/machine.providers.claude/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err252];
              } else {
                vErrors.push(err252);
              }
              errors++;
            }
          } else {
            const err253 = {
              instancePath: instancePath + "/machine.providers.claude/adapter",
              schemaPath: "#/properties/machine.providers.claude/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err253];
            } else {
              vErrors.push(err253);
            }
            errors++;
          }
        }
        if (data97.image !== undefined) {
          let data99 = data97.image;
          if (typeof data99 === "string") {
            if (func2(data99) < 1) {
              const err254 = {
                instancePath: instancePath + "/machine.providers.claude/image",
                schemaPath: "#/properties/machine.providers.claude/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err254];
              } else {
                vErrors.push(err254);
              }
              errors++;
            }
          } else {
            const err255 = {
              instancePath: instancePath + "/machine.providers.claude/image",
              schemaPath: "#/properties/machine.providers.claude/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err255];
            } else {
              vErrors.push(err255);
            }
            errors++;
          }
        }
      }
    }
    if (data["machine.providers.codex"] !== undefined) {
      let data100 = data["machine.providers.codex"];
      if (!(data100 && typeof data100 == "object" && !Array.isArray(data100)) && data100 !== null) {
        const err256 = {
          instancePath: instancePath + "/machine.providers.codex",
          schemaPath: "#/properties/machine.providers.codex/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.codex"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err256];
        } else {
          vErrors.push(err256);
        }
        errors++;
      }
      if (data100 && typeof data100 == "object" && !Array.isArray(data100)) {
        if (data100.adapter === undefined) {
          const err257 = {
            instancePath: instancePath + "/machine.providers.codex",
            schemaPath: "#/properties/machine.providers.codex/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err257];
          } else {
            vErrors.push(err257);
          }
          errors++;
        }
        if (data100.image === undefined) {
          const err258 = {
            instancePath: instancePath + "/machine.providers.codex",
            schemaPath: "#/properties/machine.providers.codex/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err258];
          } else {
            vErrors.push(err258);
          }
          errors++;
        }
        for (const key19 in data100) {
          if (!(key19 === "adapter" || key19 === "image")) {
            const err259 = {
              instancePath: instancePath + "/machine.providers.codex",
              schemaPath: "#/properties/machine.providers.codex/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key19 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err259];
            } else {
              vErrors.push(err259);
            }
            errors++;
          }
        }
        if (data100.adapter !== undefined) {
          let data101 = data100.adapter;
          if (typeof data101 === "string") {
            if (!pattern12.test(data101)) {
              const err260 = {
                instancePath: instancePath + "/machine.providers.codex/adapter",
                schemaPath: "#/properties/machine.providers.codex/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err260];
              } else {
                vErrors.push(err260);
              }
              errors++;
            }
          } else {
            const err261 = {
              instancePath: instancePath + "/machine.providers.codex/adapter",
              schemaPath: "#/properties/machine.providers.codex/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err261];
            } else {
              vErrors.push(err261);
            }
            errors++;
          }
        }
        if (data100.image !== undefined) {
          let data102 = data100.image;
          if (typeof data102 === "string") {
            if (func2(data102) < 1) {
              const err262 = {
                instancePath: instancePath + "/machine.providers.codex/image",
                schemaPath: "#/properties/machine.providers.codex/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err262];
              } else {
                vErrors.push(err262);
              }
              errors++;
            }
          } else {
            const err263 = {
              instancePath: instancePath + "/machine.providers.codex/image",
              schemaPath: "#/properties/machine.providers.codex/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err263];
            } else {
              vErrors.push(err263);
            }
            errors++;
          }
        }
      }
    }
    if (data["machine.providers.agy"] !== undefined) {
      let data103 = data["machine.providers.agy"];
      if (!(data103 && typeof data103 == "object" && !Array.isArray(data103)) && data103 !== null) {
        const err264 = {
          instancePath: instancePath + "/machine.providers.agy",
          schemaPath: "#/properties/machine.providers.agy/type",
          keyword: "type",
          params: { type: schema31.properties["machine.providers.agy"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err264];
        } else {
          vErrors.push(err264);
        }
        errors++;
      }
      if (data103 && typeof data103 == "object" && !Array.isArray(data103)) {
        if (data103.adapter === undefined) {
          const err265 = {
            instancePath: instancePath + "/machine.providers.agy",
            schemaPath: "#/properties/machine.providers.agy/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err265];
          } else {
            vErrors.push(err265);
          }
          errors++;
        }
        if (data103.image === undefined) {
          const err266 = {
            instancePath: instancePath + "/machine.providers.agy",
            schemaPath: "#/properties/machine.providers.agy/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err266];
          } else {
            vErrors.push(err266);
          }
          errors++;
        }
        for (const key20 in data103) {
          if (!(key20 === "adapter" || key20 === "image")) {
            const err267 = {
              instancePath: instancePath + "/machine.providers.agy",
              schemaPath: "#/properties/machine.providers.agy/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key20 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err267];
            } else {
              vErrors.push(err267);
            }
            errors++;
          }
        }
        if (data103.adapter !== undefined) {
          let data104 = data103.adapter;
          if (typeof data104 === "string") {
            if (!pattern12.test(data104)) {
              const err268 = {
                instancePath: instancePath + "/machine.providers.agy/adapter",
                schemaPath: "#/properties/machine.providers.agy/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err268];
              } else {
                vErrors.push(err268);
              }
              errors++;
            }
          } else {
            const err269 = {
              instancePath: instancePath + "/machine.providers.agy/adapter",
              schemaPath: "#/properties/machine.providers.agy/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err269];
            } else {
              vErrors.push(err269);
            }
            errors++;
          }
        }
        if (data103.image !== undefined) {
          let data105 = data103.image;
          if (typeof data105 === "string") {
            if (func2(data105) < 1) {
              const err270 = {
                instancePath: instancePath + "/machine.providers.agy/image",
                schemaPath: "#/properties/machine.providers.agy/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err270];
              } else {
                vErrors.push(err270);
              }
              errors++;
            }
          } else {
            const err271 = {
              instancePath: instancePath + "/machine.providers.agy/image",
              schemaPath: "#/properties/machine.providers.agy/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err271];
            } else {
              vErrors.push(err271);
            }
            errors++;
          }
        }
      }
    }
    if (data["machine.capabilities"] !== undefined) {
      let data106 = data["machine.capabilities"];
      if (!Array.isArray(data106) && data106 !== null) {
        const err272 = {
          instancePath: instancePath + "/machine.capabilities",
          schemaPath: "#/properties/machine.capabilities/type",
          keyword: "type",
          params: { type: schema31.properties["machine.capabilities"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err272];
        } else {
          vErrors.push(err272);
        }
        errors++;
      }
      if (Array.isArray(data106)) {
        const len6 = data106.length;
        for (let i10 = 0; i10 < len6; i10++) {
          let data107 = data106[i10];
          if (typeof data107 === "string") {
            if (!pattern12.test(data107)) {
              const err273 = {
                instancePath: instancePath + "/machine.capabilities/" + i10,
                schemaPath: "#/properties/machine.capabilities/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err273];
              } else {
                vErrors.push(err273);
              }
              errors++;
            }
          } else {
            const err274 = {
              instancePath: instancePath + "/machine.capabilities/" + i10,
              schemaPath: "#/properties/machine.capabilities/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err274];
            } else {
              vErrors.push(err274);
            }
            errors++;
          }
        }
        let i11 = data106.length;
        let j4;
        if (i11 > 1) {
          const indices3 = {};
          for (; i11--; ) {
            let item3 = data106[i11];
            if (typeof item3 !== "string") {
              continue;
            }
            if (typeof indices3[item3] == "number") {
              j4 = indices3[item3];
              const err275 = {
                instancePath: instancePath + "/machine.capabilities",
                schemaPath: "#/properties/machine.capabilities/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i11, j: j4 },
                message: "must NOT have duplicate items (items ## " + j4 + " and " + i11 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err275];
              } else {
                vErrors.push(err275);
              }
              errors++;
              break;
            }
            indices3[item3] = i11;
          }
        }
      }
    }
    if (data["user.model_profiles.{id}"] !== undefined) {
      let data108 = data["user.model_profiles.{id}"];
      if (data108 && typeof data108 == "object" && !Array.isArray(data108)) {
        for (const key21 in data108) {
          if (!pattern5.test(key21)) {
            const err276 = {
              instancePath: instancePath + "/user.model_profiles.{id}",
              schemaPath: "#/properties/user.model_profiles.%7Bid%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key21 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err276];
            } else {
              vErrors.push(err276);
            }
            errors++;
          }
        }
        for (const key22 in data108) {
          if (pattern5.test(key22)) {
            let data109 = data108[key22];
            if (!(data109 && typeof data109 == "object" && !Array.isArray(data109)) && data109 !== null) {
              const err277 = {
                instancePath:
                  instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["user.model_profiles.{id}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be object,null",
              };
              if (vErrors === null) {
                vErrors = [err277];
              } else {
                vErrors.push(err277);
              }
              errors++;
            }
            if (data109 && typeof data109 == "object" && !Array.isArray(data109)) {
              if (data109.provider === undefined) {
                const err278 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "provider" },
                  message: "must have required property '" + "provider" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err278];
                } else {
                  vErrors.push(err278);
                }
                errors++;
              }
              if (data109.model === undefined) {
                const err279 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "model" },
                  message: "must have required property '" + "model" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err279];
                } else {
                  vErrors.push(err279);
                }
                errors++;
              }
              if (data109.effort === undefined) {
                const err280 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "effort" },
                  message: "must have required property '" + "effort" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err280];
                } else {
                  vErrors.push(err280);
                }
                errors++;
              }
              if (data109.modelClass === undefined) {
                const err281 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "modelClass" },
                  message: "must have required property '" + "modelClass" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err281];
                } else {
                  vErrors.push(err281);
                }
                errors++;
              }
              for (const key23 in data109) {
                if (!(key23 === "provider" || key23 === "model" || key23 === "effort" || key23 === "modelClass")) {
                  const err282 = {
                    instancePath:
                      instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key23 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err282];
                  } else {
                    vErrors.push(err282);
                  }
                  errors++;
                }
              }
              if (data109.provider !== undefined) {
                let data110 = data109.provider;
                if (typeof data110 !== "string") {
                  const err283 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/provider",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err283];
                  } else {
                    vErrors.push(err283);
                  }
                  errors++;
                }
                if (!(data110 === "claude" || data110 === "codex" || data110 === "agy")) {
                  const err284 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/provider",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/enum",
                    keyword: "enum",
                    params: {
                      allowedValues:
                        schema31.properties["user.model_profiles.{id}"].patternProperties[
                          "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                        ].properties.provider.enum,
                    },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err284];
                  } else {
                    vErrors.push(err284);
                  }
                  errors++;
                }
              }
              if (data109.model !== undefined) {
                let data111 = data109.model;
                if (typeof data111 === "string") {
                  if (func2(data111) < 1) {
                    const err285 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/model",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err285];
                    } else {
                      vErrors.push(err285);
                    }
                    errors++;
                  }
                } else {
                  const err286 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/model",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err286];
                  } else {
                    vErrors.push(err286);
                  }
                  errors++;
                }
              }
              if (data109.effort !== undefined) {
                let data112 = data109.effort;
                if (typeof data112 === "string") {
                  if (!pattern12.test(data112)) {
                    const err287 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/effort",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err287];
                    } else {
                      vErrors.push(err287);
                    }
                    errors++;
                  }
                } else {
                  const err288 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/effort",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err288];
                  } else {
                    vErrors.push(err288);
                  }
                  errors++;
                }
              }
              if (data109.modelClass !== undefined) {
                let data113 = data109.modelClass;
                if (typeof data113 === "string") {
                  if (!pattern12.test(data113)) {
                    const err289 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/modelClass",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err289];
                    } else {
                      vErrors.push(err289);
                    }
                    errors++;
                  }
                } else {
                  const err290 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/modelClass",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err290];
                  } else {
                    vErrors.push(err290);
                  }
                  errors++;
                }
              }
            }
          }
        }
      } else {
        const err291 = {
          instancePath: instancePath + "/user.model_profiles.{id}",
          schemaPath: "#/properties/user.model_profiles.%7Bid%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err291];
        } else {
          vErrors.push(err291);
        }
        errors++;
      }
    }
    if (data["project.bindings.{role}"] !== undefined) {
      let data114 = data["project.bindings.{role}"];
      if (data114 && typeof data114 == "object" && !Array.isArray(data114)) {
        for (const key24 in data114) {
          if (!pattern5.test(key24)) {
            const err292 = {
              instancePath: instancePath + "/project.bindings.{role}",
              schemaPath: "#/properties/project.bindings.%7Brole%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key24 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err292];
            } else {
              vErrors.push(err292);
            }
            errors++;
          }
        }
        for (const key25 in data114) {
          if (pattern5.test(key25)) {
            let data115 = data114[key25];
            if (!(data115 && typeof data115 == "object" && !Array.isArray(data115)) && data115 !== null) {
              const err293 = {
                instancePath:
                  instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["project.bindings.{role}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be object,null",
              };
              if (vErrors === null) {
                vErrors = [err293];
              } else {
                vErrors.push(err293);
              }
              errors++;
            }
            if (data115 && typeof data115 == "object" && !Array.isArray(data115)) {
              if (data115.chain === undefined) {
                const err294 = {
                  instancePath:
                    instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "chain" },
                  message: "must have required property '" + "chain" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err294];
                } else {
                  vErrors.push(err294);
                }
                errors++;
              }
              for (const key26 in data115) {
                if (!(key26 === "chain" || key26 === "distinct_provider_from")) {
                  const err295 = {
                    instancePath:
                      instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key26 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err295];
                  } else {
                    vErrors.push(err295);
                  }
                  errors++;
                }
              }
              if (data115.chain !== undefined) {
                let data116 = data115.chain;
                if (Array.isArray(data116)) {
                  const len7 = data116.length;
                  for (let i12 = 0; i12 < len7; i12++) {
                    let data117 = data116[i12];
                    if (typeof data117 === "string") {
                      if (!pattern12.test(data117)) {
                        const err296 = {
                          instancePath:
                            instancePath +
                            "/project.bindings.{role}/" +
                            key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                            "/chain/" +
                            i12,
                          schemaPath:
                            "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err296];
                        } else {
                          vErrors.push(err296);
                        }
                        errors++;
                      }
                    } else {
                      const err297 = {
                        instancePath:
                          instancePath +
                          "/project.bindings.{role}/" +
                          key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                          "/chain/" +
                          i12,
                        schemaPath:
                          "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err297];
                      } else {
                        vErrors.push(err297);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err298 = {
                    instancePath:
                      instancePath +
                      "/project.bindings.{role}/" +
                      key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/chain",
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err298];
                  } else {
                    vErrors.push(err298);
                  }
                  errors++;
                }
              }
              if (data115.distinct_provider_from !== undefined) {
                let data118 = data115.distinct_provider_from;
                if (typeof data118 === "string") {
                  if (!pattern12.test(data118)) {
                    const err299 = {
                      instancePath:
                        instancePath +
                        "/project.bindings.{role}/" +
                        key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/distinct_provider_from",
                      schemaPath:
                        "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err299];
                    } else {
                      vErrors.push(err299);
                    }
                    errors++;
                  }
                } else {
                  const err300 = {
                    instancePath:
                      instancePath +
                      "/project.bindings.{role}/" +
                      key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/distinct_provider_from",
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err300];
                  } else {
                    vErrors.push(err300);
                  }
                  errors++;
                }
              }
            }
          }
        }
      } else {
        const err301 = {
          instancePath: instancePath + "/project.bindings.{role}",
          schemaPath: "#/properties/project.bindings.%7Brole%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err301];
        } else {
          vErrors.push(err301);
        }
        errors++;
      }
    }
    if (data["project.bindings.removal_mode"] !== undefined) {
      let data119 = data["project.bindings.removal_mode"];
      if (typeof data119 !== "string" && data119 !== null) {
        const err302 = {
          instancePath: instancePath + "/project.bindings.removal_mode",
          schemaPath: "#/properties/project.bindings.removal_mode/type",
          keyword: "type",
          params: { type: schema31.properties["project.bindings.removal_mode"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err302];
        } else {
          vErrors.push(err302);
        }
        errors++;
      }
      if (!(data119 === "drain" || data119 === "stop_now" || data119 === null)) {
        const err303 = {
          instancePath: instancePath + "/project.bindings.removal_mode",
          schemaPath: "#/properties/project.bindings.removal_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.bindings.removal_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err303];
        } else {
          vErrors.push(err303);
        }
        errors++;
      }
    }
    if (data["failover.wait_under"] !== undefined) {
      let data120 = data["failover.wait_under"];
      const _errs306 = errors;
      let valid62 = false;
      let passing8 = null;
      const _errs307 = errors;
      if (typeof data120 === "string") {
        if (!pattern13.test(data120)) {
          const err304 = {
            instancePath: instancePath + "/failover.wait_under",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err304];
          } else {
            vErrors.push(err304);
          }
          errors++;
        }
      } else {
        const err305 = {
          instancePath: instancePath + "/failover.wait_under",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err305];
        } else {
          vErrors.push(err305);
        }
        errors++;
      }
      var _valid8 = _errs307 === errors;
      if (_valid8) {
        valid62 = true;
        passing8 = 0;
      }
      const _errs310 = errors;
      if (data120 !== null) {
        const err306 = {
          instancePath: instancePath + "/failover.wait_under",
          schemaPath: "#/properties/failover.wait_under/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err306];
        } else {
          vErrors.push(err306);
        }
        errors++;
      }
      var _valid8 = _errs310 === errors;
      if (_valid8 && valid62) {
        valid62 = false;
        passing8 = [passing8, 1];
      } else {
        if (_valid8) {
          valid62 = true;
          passing8 = 1;
        }
      }
      if (!valid62) {
        const err307 = {
          instancePath: instancePath + "/failover.wait_under",
          schemaPath: "#/properties/failover.wait_under/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing8 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err307];
        } else {
          vErrors.push(err307);
        }
        errors++;
      } else {
        errors = _errs306;
        if (vErrors !== null) {
          if (_errs306) {
            vErrors.length = _errs306;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["failover.on_exhausted"] !== undefined) {
      let data121 = data["failover.on_exhausted"];
      if (typeof data121 !== "string" && data121 !== null) {
        const err308 = {
          instancePath: instancePath + "/failover.on_exhausted",
          schemaPath: "#/properties/failover.on_exhausted/type",
          keyword: "type",
          params: { type: schema31.properties["failover.on_exhausted"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err308];
        } else {
          vErrors.push(err308);
        }
        errors++;
      }
      if (!(data121 === "wait" || data121 === "ask" || data121 === null)) {
        const err309 = {
          instancePath: instancePath + "/failover.on_exhausted",
          schemaPath: "#/properties/failover.on_exhausted/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["failover.on_exhausted"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err309];
        } else {
          vErrors.push(err309);
        }
        errors++;
      }
    }
    if (data["project.placement"] !== undefined) {
      let data122 = data["project.placement"];
      if (!(data122 && typeof data122 == "object" && !Array.isArray(data122)) && data122 !== null) {
        const err310 = {
          instancePath: instancePath + "/project.placement",
          schemaPath: "#/properties/project.placement/type",
          keyword: "type",
          params: { type: schema31.properties["project.placement"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err310];
        } else {
          vErrors.push(err310);
        }
        errors++;
      }
      if (data122 && typeof data122 == "object" && !Array.isArray(data122)) {
        for (const key27 in data122) {
          if (!(key27 === "prefer" || key27 === "require")) {
            const err311 = {
              instancePath: instancePath + "/project.placement",
              schemaPath: "#/properties/project.placement/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key27 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err311];
            } else {
              vErrors.push(err311);
            }
            errors++;
          }
        }
        if (data122.prefer !== undefined) {
          let data123 = data122.prefer;
          if (typeof data123 === "string") {
            if (!pattern12.test(data123)) {
              const err312 = {
                instancePath: instancePath + "/project.placement/prefer",
                schemaPath: "#/properties/project.placement/properties/prefer/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err312];
              } else {
                vErrors.push(err312);
              }
              errors++;
            }
          } else {
            const err313 = {
              instancePath: instancePath + "/project.placement/prefer",
              schemaPath: "#/properties/project.placement/properties/prefer/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err313];
            } else {
              vErrors.push(err313);
            }
            errors++;
          }
        }
        if (data122.require !== undefined) {
          let data124 = data122.require;
          if (Array.isArray(data124)) {
            const len8 = data124.length;
            for (let i13 = 0; i13 < len8; i13++) {
              let data125 = data124[i13];
              if (typeof data125 === "string") {
                if (!pattern12.test(data125)) {
                  const err314 = {
                    instancePath: instancePath + "/project.placement/require/" + i13,
                    schemaPath: "#/properties/project.placement/properties/require/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err314];
                  } else {
                    vErrors.push(err314);
                  }
                  errors++;
                }
              } else {
                const err315 = {
                  instancePath: instancePath + "/project.placement/require/" + i13,
                  schemaPath: "#/properties/project.placement/properties/require/items/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err315];
                } else {
                  vErrors.push(err315);
                }
                errors++;
              }
            }
            let i14 = data124.length;
            let j5;
            if (i14 > 1) {
              const indices4 = {};
              for (; i14--; ) {
                let item4 = data124[i14];
                if (typeof item4 !== "string") {
                  continue;
                }
                if (typeof indices4[item4] == "number") {
                  j5 = indices4[item4];
                  const err316 = {
                    instancePath: instancePath + "/project.placement/require",
                    schemaPath: "#/properties/project.placement/properties/require/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i14, j: j5 },
                    message: "must NOT have duplicate items (items ## " + j5 + " and " + i14 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err316];
                  } else {
                    vErrors.push(err316);
                  }
                  errors++;
                  break;
                }
                indices4[item4] = i14;
              }
            }
          } else {
            const err317 = {
              instancePath: instancePath + "/project.placement/require",
              schemaPath: "#/properties/project.placement/properties/require/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err317];
            } else {
              vErrors.push(err317);
            }
            errors++;
          }
        }
      }
    }
    if (data["policy.preset"] !== undefined) {
      let data126 = data["policy.preset"];
      if (typeof data126 !== "string" && data126 !== null) {
        const err318 = {
          instancePath: instancePath + "/policy.preset",
          schemaPath: "#/properties/policy.preset/type",
          keyword: "type",
          params: { type: schema31.properties["policy.preset"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err318];
        } else {
          vErrors.push(err318);
        }
        errors++;
      }
      if (
        !(
          data126 === "observe" ||
          data126 === "restricted" ||
          data126 === "supervised" ||
          data126 === "standard" ||
          data126 === null
        )
      ) {
        const err319 = {
          instancePath: instancePath + "/policy.preset",
          schemaPath: "#/properties/policy.preset/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["policy.preset"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err319];
        } else {
          vErrors.push(err319);
        }
        errors++;
      }
    }
    if (data["policy.hard_deny"] !== undefined) {
      let data127 = data["policy.hard_deny"];
      if (Array.isArray(data127)) {
        const len9 = data127.length;
        for (let i15 = 0; i15 < len9; i15++) {
          let data128 = data127[i15];
          if (typeof data128 === "string") {
            if (!pattern4.test(data128)) {
              const err320 = {
                instancePath: instancePath + "/policy.hard_deny/" + i15,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err320];
              } else {
                vErrors.push(err320);
              }
              errors++;
            }
          } else {
            const err321 = {
              instancePath: instancePath + "/policy.hard_deny/" + i15,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err321];
            } else {
              vErrors.push(err321);
            }
            errors++;
          }
        }
        let i16 = data127.length;
        let j6;
        if (i16 > 1) {
          outer1: for (; i16--; ) {
            for (j6 = i16; j6--; ) {
              if (func0(data127[i16], data127[j6])) {
                const err322 = {
                  instancePath: instancePath + "/policy.hard_deny",
                  schemaPath: "#/properties/policy.hard_deny/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i16, j: j6 },
                  message: "must NOT have duplicate items (items ## " + j6 + " and " + i16 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err322];
                } else {
                  vErrors.push(err322);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err323 = {
          instancePath: instancePath + "/policy.hard_deny",
          schemaPath: "#/properties/policy.hard_deny/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err323];
        } else {
          vErrors.push(err323);
        }
        errors++;
      }
    }
    if (data["policy.protected_paths"] !== undefined) {
      let data129 = data["policy.protected_paths"];
      if (Array.isArray(data129)) {
        const len10 = data129.length;
        for (let i17 = 0; i17 < len10; i17++) {
          let data130 = data129[i17];
          if (typeof data130 === "string") {
            if (func2(data130) < 1) {
              const err324 = {
                instancePath: instancePath + "/policy.protected_paths/" + i17,
                schemaPath: "#/properties/policy.protected_paths/items/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err324];
              } else {
                vErrors.push(err324);
              }
              errors++;
            }
          } else {
            const err325 = {
              instancePath: instancePath + "/policy.protected_paths/" + i17,
              schemaPath: "#/properties/policy.protected_paths/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err325];
            } else {
              vErrors.push(err325);
            }
            errors++;
          }
        }
        let i18 = data129.length;
        let j7;
        if (i18 > 1) {
          const indices5 = {};
          for (; i18--; ) {
            let item5 = data129[i18];
            if (typeof item5 !== "string") {
              continue;
            }
            if (typeof indices5[item5] == "number") {
              j7 = indices5[item5];
              const err326 = {
                instancePath: instancePath + "/policy.protected_paths",
                schemaPath: "#/properties/policy.protected_paths/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i18, j: j7 },
                message: "must NOT have duplicate items (items ## " + j7 + " and " + i18 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err326];
              } else {
                vErrors.push(err326);
              }
              errors++;
              break;
            }
            indices5[item5] = i18;
          }
        }
      } else {
        const err327 = {
          instancePath: instancePath + "/policy.protected_paths",
          schemaPath: "#/properties/policy.protected_paths/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err327];
        } else {
          vErrors.push(err327);
        }
        errors++;
      }
    }
    if (data["policy.approval.action_ttl"] !== undefined) {
      let data131 = data["policy.approval.action_ttl"];
      if (!(data131 && typeof data131 == "object" && !Array.isArray(data131)) && data131 !== null) {
        const err328 = {
          instancePath: instancePath + "/policy.approval.action_ttl",
          schemaPath: "#/properties/policy.approval.action_ttl/type",
          keyword: "type",
          params: { type: schema31.properties["policy.approval.action_ttl"].type },
          message: "must be object,null",
        };
        if (vErrors === null) {
          vErrors = [err328];
        } else {
          vErrors.push(err328);
        }
        errors++;
      }
      if (data131 && typeof data131 == "object" && !Array.isArray(data131)) {
        if (data131.t2 === undefined) {
          const err329 = {
            instancePath: instancePath + "/policy.approval.action_ttl",
            schemaPath: "#/properties/policy.approval.action_ttl/required",
            keyword: "required",
            params: { missingProperty: "t2" },
            message: "must have required property '" + "t2" + "'",
          };
          if (vErrors === null) {
            vErrors = [err329];
          } else {
            vErrors.push(err329);
          }
          errors++;
        }
        if (data131.t3 === undefined) {
          const err330 = {
            instancePath: instancePath + "/policy.approval.action_ttl",
            schemaPath: "#/properties/policy.approval.action_ttl/required",
            keyword: "required",
            params: { missingProperty: "t3" },
            message: "must have required property '" + "t3" + "'",
          };
          if (vErrors === null) {
            vErrors = [err330];
          } else {
            vErrors.push(err330);
          }
          errors++;
        }
        for (const key28 in data131) {
          if (!(key28 === "t2" || key28 === "t3")) {
            const err331 = {
              instancePath: instancePath + "/policy.approval.action_ttl",
              schemaPath: "#/properties/policy.approval.action_ttl/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key28 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err331];
            } else {
              vErrors.push(err331);
            }
            errors++;
          }
        }
        if (data131.t2 !== undefined) {
          let data132 = data131.t2;
          if (typeof data132 === "string") {
            if (!pattern13.test(data132)) {
              const err332 = {
                instancePath: instancePath + "/policy.approval.action_ttl/t2",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err332];
              } else {
                vErrors.push(err332);
              }
              errors++;
            }
          } else {
            const err333 = {
              instancePath: instancePath + "/policy.approval.action_ttl/t2",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err333];
            } else {
              vErrors.push(err333);
            }
            errors++;
          }
        }
        if (data131.t3 !== undefined) {
          let data133 = data131.t3;
          if (typeof data133 === "string") {
            if (!pattern13.test(data133)) {
              const err334 = {
                instancePath: instancePath + "/policy.approval.action_ttl/t3",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err334];
              } else {
                vErrors.push(err334);
              }
              errors++;
            }
          } else {
            const err335 = {
              instancePath: instancePath + "/policy.approval.action_ttl/t3",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err335];
            } else {
              vErrors.push(err335);
            }
            errors++;
          }
        }
      }
    }
    if (data["policy.cache_max_age"] !== undefined) {
      let data134 = data["policy.cache_max_age"];
      const _errs344 = errors;
      let valid78 = false;
      let passing9 = null;
      const _errs345 = errors;
      if (typeof data134 === "string") {
        if (!pattern13.test(data134)) {
          const err336 = {
            instancePath: instancePath + "/policy.cache_max_age",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err336];
          } else {
            vErrors.push(err336);
          }
          errors++;
        }
      } else {
        const err337 = {
          instancePath: instancePath + "/policy.cache_max_age",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err337];
        } else {
          vErrors.push(err337);
        }
        errors++;
      }
      var _valid9 = _errs345 === errors;
      if (_valid9) {
        valid78 = true;
        passing9 = 0;
      }
      const _errs348 = errors;
      if (data134 !== null) {
        const err338 = {
          instancePath: instancePath + "/policy.cache_max_age",
          schemaPath: "#/properties/policy.cache_max_age/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err338];
        } else {
          vErrors.push(err338);
        }
        errors++;
      }
      var _valid9 = _errs348 === errors;
      if (_valid9 && valid78) {
        valid78 = false;
        passing9 = [passing9, 1];
      } else {
        if (_valid9) {
          valid78 = true;
          passing9 = 1;
        }
      }
      if (!valid78) {
        const err339 = {
          instancePath: instancePath + "/policy.cache_max_age",
          schemaPath: "#/properties/policy.cache_max_age/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing9 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err339];
        } else {
          vErrors.push(err339);
        }
        errors++;
      } else {
        errors = _errs344;
        if (vErrors !== null) {
          if (_errs344) {
            vErrors.length = _errs344;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["policy.approval.t2_quorum_allowed"] !== undefined) {
      let data135 = data["policy.approval.t2_quorum_allowed"];
      if (typeof data135 !== "boolean" && data135 !== null) {
        const err340 = {
          instancePath: instancePath + "/policy.approval.t2_quorum_allowed",
          schemaPath: "#/properties/policy.approval.t2_quorum_allowed/type",
          keyword: "type",
          params: { type: schema31.properties["policy.approval.t2_quorum_allowed"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err340];
        } else {
          vErrors.push(err340);
        }
        errors++;
      }
    }
    if (data["approvals.approver"] !== undefined) {
      let data136 = data["approvals.approver"];
      if (typeof data136 !== "string" && data136 !== null) {
        const err341 = {
          instancePath: instancePath + "/approvals.approver",
          schemaPath: "#/properties/approvals.approver/type",
          keyword: "type",
          params: { type: schema31.properties["approvals.approver"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err341];
        } else {
          vErrors.push(err341);
        }
        errors++;
      }
      if (!(data136 === "owner" || data136 === "delegated_role" || data136 === null)) {
        const err342 = {
          instancePath: instancePath + "/approvals.approver",
          schemaPath: "#/properties/approvals.approver/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["approvals.approver"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err342];
        } else {
          vErrors.push(err342);
        }
        errors++;
      }
    }
    if (data["approvals.structured_facts_model"] !== undefined) {
      let data137 = data["approvals.structured_facts_model"];
      if (typeof data137 !== "string" && data137 !== null) {
        const err343 = {
          instancePath: instancePath + "/approvals.structured_facts_model",
          schemaPath: "#/properties/approvals.structured_facts_model/type",
          keyword: "type",
          params: { type: schema31.properties["approvals.structured_facts_model"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err343];
        } else {
          vErrors.push(err343);
        }
        errors++;
      }
      if (!(data137 === "off" || data137 === "local" || data137 === null)) {
        const err344 = {
          instancePath: instancePath + "/approvals.structured_facts_model",
          schemaPath: "#/properties/approvals.structured_facts_model/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["approvals.structured_facts_model"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err344];
        } else {
          vErrors.push(err344);
        }
        errors++;
      }
    }
    if (data["project.ship_gate.policy"] !== undefined) {
      let data138 = data["project.ship_gate.policy"];
      if (typeof data138 !== "string" && data138 !== null) {
        const err345 = {
          instancePath: instancePath + "/project.ship_gate.policy",
          schemaPath: "#/properties/project.ship_gate.policy/type",
          keyword: "type",
          params: { type: schema31.properties["project.ship_gate.policy"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err345];
        } else {
          vErrors.push(err345);
        }
        errors++;
      }
      if (!(data138 === "always_ask" || data138 === "two_way_auto" || data138 === null)) {
        const err346 = {
          instancePath: instancePath + "/project.ship_gate.policy",
          schemaPath: "#/properties/project.ship_gate.policy/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["project.ship_gate.policy"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err346];
        } else {
          vErrors.push(err346);
        }
        errors++;
      }
    }
    if (data["project.boundary"] !== undefined) {
      let data139 = data["project.boundary"];
      if (!Array.isArray(data139) && data139 !== null) {
        const err347 = {
          instancePath: instancePath + "/project.boundary",
          schemaPath: "#/properties/project.boundary/type",
          keyword: "type",
          params: { type: schema31.properties["project.boundary"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err347];
        } else {
          vErrors.push(err347);
        }
        errors++;
      }
      if (Array.isArray(data139)) {
        const len11 = data139.length;
        for (let i19 = 0; i19 < len11; i19++) {
          let data140 = data139[i19];
          if (typeof data140 === "string") {
            if (!pattern4.test(data140)) {
              const err348 = {
                instancePath: instancePath + "/project.boundary/" + i19,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err348];
              } else {
                vErrors.push(err348);
              }
              errors++;
            }
          } else {
            const err349 = {
              instancePath: instancePath + "/project.boundary/" + i19,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err349];
            } else {
              vErrors.push(err349);
            }
            errors++;
          }
        }
        let i20 = data139.length;
        let j8;
        if (i20 > 1) {
          outer2: for (; i20--; ) {
            for (j8 = i20; j8--; ) {
              if (func0(data139[i20], data139[j8])) {
                const err350 = {
                  instancePath: instancePath + "/project.boundary",
                  schemaPath: "#/properties/project.boundary/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i20, j: j8 },
                  message: "must NOT have duplicate items (items ## " + j8 + " and " + i20 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err350];
                } else {
                  vErrors.push(err350);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      }
    }
    if (data["project.trust.sources"] !== undefined) {
      let data141 = data["project.trust.sources"];
      if (!Array.isArray(data141) && data141 !== null) {
        const err351 = {
          instancePath: instancePath + "/project.trust.sources",
          schemaPath: "#/properties/project.trust.sources/type",
          keyword: "type",
          params: { type: schema31.properties["project.trust.sources"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err351];
        } else {
          vErrors.push(err351);
        }
        errors++;
      }
      if (Array.isArray(data141)) {
        const len12 = data141.length;
        for (let i21 = 0; i21 < len12; i21++) {
          let data142 = data141[i21];
          if (typeof data142 === "string") {
            if (!pattern4.test(data142)) {
              const err352 = {
                instancePath: instancePath + "/project.trust.sources/" + i21,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err352];
              } else {
                vErrors.push(err352);
              }
              errors++;
            }
          } else {
            const err353 = {
              instancePath: instancePath + "/project.trust.sources/" + i21,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err353];
            } else {
              vErrors.push(err353);
            }
            errors++;
          }
        }
        let i22 = data141.length;
        let j9;
        if (i22 > 1) {
          outer3: for (; i22--; ) {
            for (j9 = i22; j9--; ) {
              if (func0(data141[i22], data141[j9])) {
                const err354 = {
                  instancePath: instancePath + "/project.trust.sources",
                  schemaPath: "#/properties/project.trust.sources/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i22, j: j9 },
                  message: "must NOT have duplicate items (items ## " + j9 + " and " + i22 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err354];
                } else {
                  vErrors.push(err354);
                }
                errors++;
                break outer3;
              }
            }
          }
        }
      }
    }
    if (data["taint.pinned_dependencies"] !== undefined) {
      let data143 = data["taint.pinned_dependencies"];
      if (typeof data143 !== "string" && data143 !== null) {
        const err355 = {
          instancePath: instancePath + "/taint.pinned_dependencies",
          schemaPath: "#/properties/taint.pinned_dependencies/type",
          keyword: "type",
          params: { type: schema31.properties["taint.pinned_dependencies"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err355];
        } else {
          vErrors.push(err355);
        }
        errors++;
      }
      if (!(data143 === "untrusted" || data143 === "trusted" || data143 === null)) {
        const err356 = {
          instancePath: instancePath + "/taint.pinned_dependencies",
          schemaPath: "#/properties/taint.pinned_dependencies/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["taint.pinned_dependencies"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err356];
        } else {
          vErrors.push(err356);
        }
        errors++;
      }
    }
    if (data["ci.tainted_mode"] !== undefined) {
      let data144 = data["ci.tainted_mode"];
      if (typeof data144 !== "string" && data144 !== null) {
        const err357 = {
          instancePath: instancePath + "/ci.tainted_mode",
          schemaPath: "#/properties/ci.tainted_mode/type",
          keyword: "type",
          params: { type: schema31.properties["ci.tainted_mode"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err357];
        } else {
          vErrors.push(err357);
        }
        errors++;
      }
      if (
        !(data144 === "deny" || data144 === "after_approval" || data144 === "restricted_runner" || data144 === null)
      ) {
        const err358 = {
          instancePath: instancePath + "/ci.tainted_mode",
          schemaPath: "#/properties/ci.tainted_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["ci.tainted_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err358];
        } else {
          vErrors.push(err358);
        }
        errors++;
      }
    }
    if (data["project.ci.runners"] !== undefined) {
      let data145 = data["project.ci.runners"];
      if (!Array.isArray(data145) && data145 !== null) {
        const err359 = {
          instancePath: instancePath + "/project.ci.runners",
          schemaPath: "#/properties/project.ci.runners/type",
          keyword: "type",
          params: { type: schema31.properties["project.ci.runners"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err359];
        } else {
          vErrors.push(err359);
        }
        errors++;
      }
      if (Array.isArray(data145)) {
        const len13 = data145.length;
        for (let i23 = 0; i23 < len13; i23++) {
          let data146 = data145[i23];
          if (typeof data146 === "string") {
            if (!pattern4.test(data146)) {
              const err360 = {
                instancePath: instancePath + "/project.ci.runners/" + i23,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err360];
              } else {
                vErrors.push(err360);
              }
              errors++;
            }
          } else {
            const err361 = {
              instancePath: instancePath + "/project.ci.runners/" + i23,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err361];
            } else {
              vErrors.push(err361);
            }
            errors++;
          }
        }
        let i24 = data145.length;
        let j10;
        if (i24 > 1) {
          outer4: for (; i24--; ) {
            for (j10 = i24; j10--; ) {
              if (func0(data145[i24], data145[j10])) {
                const err362 = {
                  instancePath: instancePath + "/project.ci.runners",
                  schemaPath: "#/properties/project.ci.runners/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i24, j: j10 },
                  message: "must NOT have duplicate items (items ## " + j10 + " and " + i24 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err362];
                } else {
                  vErrors.push(err362);
                }
                errors++;
                break outer4;
              }
            }
          }
        }
      }
    }
    if (data["research.sensitive_web"] !== undefined) {
      let data147 = data["research.sensitive_web"];
      if (typeof data147 !== "string" && data147 !== null) {
        const err363 = {
          instancePath: instancePath + "/research.sensitive_web",
          schemaPath: "#/properties/research.sensitive_web/type",
          keyword: "type",
          params: { type: schema31.properties["research.sensitive_web"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err363];
        } else {
          vErrors.push(err363);
        }
        errors++;
      }
      if (
        !(
          data147 === "deny" ||
          data147 === "release" ||
          data147 === "trusted_origins" ||
          data147 === "deterministic_release" ||
          data147 === null
        )
      ) {
        const err364 = {
          instancePath: instancePath + "/research.sensitive_web",
          schemaPath: "#/properties/research.sensitive_web/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["research.sensitive_web"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err364];
        } else {
          vErrors.push(err364);
        }
        errors++;
      }
    }
    if (data["research.release.max_bytes"] !== undefined) {
      let data148 = data["research.release.max_bytes"];
      if (!(typeof data148 == "number" && !(data148 % 1) && !isNaN(data148) && isFinite(data148)) && data148 !== null) {
        const err365 = {
          instancePath: instancePath + "/research.release.max_bytes",
          schemaPath: "#/properties/research.release.max_bytes/type",
          keyword: "type",
          params: { type: schema31.properties["research.release.max_bytes"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err365];
        } else {
          vErrors.push(err365);
        }
        errors++;
      }
      if (typeof data148 == "number" && isFinite(data148)) {
        if (data148 > 9007199254740991 || isNaN(data148)) {
          const err366 = {
            instancePath: instancePath + "/research.release.max_bytes",
            schemaPath: "#/properties/research.release.max_bytes/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err366];
          } else {
            vErrors.push(err366);
          }
          errors++;
        }
        if (data148 < 1 || isNaN(data148)) {
          const err367 = {
            instancePath: instancePath + "/research.release.max_bytes",
            schemaPath: "#/properties/research.release.max_bytes/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err367];
          } else {
            vErrors.push(err367);
          }
          errors++;
        }
      }
    }
    if (data["research.trusted_origins"] !== undefined) {
      let data149 = data["research.trusted_origins"];
      if (!Array.isArray(data149) && data149 !== null) {
        const err368 = {
          instancePath: instancePath + "/research.trusted_origins",
          schemaPath: "#/properties/research.trusted_origins/type",
          keyword: "type",
          params: { type: schema31.properties["research.trusted_origins"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err368];
        } else {
          vErrors.push(err368);
        }
        errors++;
      }
      if (Array.isArray(data149)) {
        const len14 = data149.length;
        for (let i25 = 0; i25 < len14; i25++) {
          let data150 = data149[i25];
          if (typeof data150 === "string") {
            if (!pattern52.test(data150)) {
              const err369 = {
                instancePath: instancePath + "/research.trusted_origins/" + i25,
                schemaPath: "#/properties/research.trusted_origins/items/pattern",
                keyword: "pattern",
                params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err369];
              } else {
                vErrors.push(err369);
              }
              errors++;
            }
          } else {
            const err370 = {
              instancePath: instancePath + "/research.trusted_origins/" + i25,
              schemaPath: "#/properties/research.trusted_origins/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err370];
            } else {
              vErrors.push(err370);
            }
            errors++;
          }
        }
        let i26 = data149.length;
        let j11;
        if (i26 > 1) {
          const indices6 = {};
          for (; i26--; ) {
            let item6 = data149[i26];
            if (typeof item6 !== "string") {
              continue;
            }
            if (typeof indices6[item6] == "number") {
              j11 = indices6[item6];
              const err371 = {
                instancePath: instancePath + "/research.trusted_origins",
                schemaPath: "#/properties/research.trusted_origins/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i26, j: j11 },
                message: "must NOT have duplicate items (items ## " + j11 + " and " + i26 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err371];
              } else {
                vErrors.push(err371);
              }
              errors++;
              break;
            }
            indices6[item6] = i26;
          }
        }
      }
    }
    if (data["policy.research.mode"] !== undefined) {
      let data151 = data["policy.research.mode"];
      if (typeof data151 !== "string" && data151 !== null) {
        const err372 = {
          instancePath: instancePath + "/policy.research.mode",
          schemaPath: "#/properties/policy.research.mode/type",
          keyword: "type",
          params: { type: schema31.properties["policy.research.mode"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err372];
        } else {
          vErrors.push(err372);
        }
        errors++;
      }
      if (!(data151 === "code_only" || data151 === "code_first" || data151 === "web_only" || data151 === null)) {
        const err373 = {
          instancePath: instancePath + "/policy.research.mode",
          schemaPath: "#/properties/policy.research.mode/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["policy.research.mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err373];
        } else {
          vErrors.push(err373);
        }
        errors++;
      }
    }
    if (data["secrets.on_detect"] !== undefined) {
      let data152 = data["secrets.on_detect"];
      if (typeof data152 !== "string" && data152 !== null) {
        const err374 = {
          instancePath: instancePath + "/secrets.on_detect",
          schemaPath: "#/properties/secrets.on_detect/type",
          keyword: "type",
          params: { type: schema31.properties["secrets.on_detect"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err374];
        } else {
          vErrors.push(err374);
        }
        errors++;
      }
      if (!(data152 === "quarantine" || data152 === null)) {
        const err375 = {
          instancePath: instancePath + "/secrets.on_detect",
          schemaPath: "#/properties/secrets.on_detect/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["secrets.on_detect"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err375];
        } else {
          vErrors.push(err375);
        }
        errors++;
      }
    }
    if (data["project.knowledge.shared_scopes"] !== undefined) {
      let data153 = data["project.knowledge.shared_scopes"];
      if (!Array.isArray(data153) && data153 !== null) {
        const err376 = {
          instancePath: instancePath + "/project.knowledge.shared_scopes",
          schemaPath: "#/properties/project.knowledge.shared_scopes/type",
          keyword: "type",
          params: { type: schema31.properties["project.knowledge.shared_scopes"].type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err376];
        } else {
          vErrors.push(err376);
        }
        errors++;
      }
      if (Array.isArray(data153)) {
        const len15 = data153.length;
        for (let i27 = 0; i27 < len15; i27++) {
          let data154 = data153[i27];
          if (typeof data154 === "string") {
            if (!pattern4.test(data154)) {
              const err377 = {
                instancePath: instancePath + "/project.knowledge.shared_scopes/" + i27,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err377];
              } else {
                vErrors.push(err377);
              }
              errors++;
            }
          } else {
            const err378 = {
              instancePath: instancePath + "/project.knowledge.shared_scopes/" + i27,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err378];
            } else {
              vErrors.push(err378);
            }
            errors++;
          }
        }
        let i28 = data153.length;
        let j12;
        if (i28 > 1) {
          outer5: for (; i28--; ) {
            for (j12 = i28; j12--; ) {
              if (func0(data153[i28], data153[j12])) {
                const err379 = {
                  instancePath: instancePath + "/project.knowledge.shared_scopes",
                  schemaPath: "#/properties/project.knowledge.shared_scopes/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i28, j: j12 },
                  message: "must NOT have duplicate items (items ## " + j12 + " and " + i28 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err379];
                } else {
                  vErrors.push(err379);
                }
                errors++;
                break outer5;
              }
            }
          }
        }
      }
    }
    if (data["temporal.namespace_mode"] !== undefined) {
      let data155 = data["temporal.namespace_mode"];
      if (typeof data155 !== "string" && data155 !== null) {
        const err380 = {
          instancePath: instancePath + "/temporal.namespace_mode",
          schemaPath: "#/properties/temporal.namespace_mode/type",
          keyword: "type",
          params: { type: schema31.properties["temporal.namespace_mode"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err380];
        } else {
          vErrors.push(err380);
        }
        errors++;
      }
      if (!(data155 === "per_project" || data155 === "shared" || data155 === null)) {
        const err381 = {
          instancePath: instancePath + "/temporal.namespace_mode",
          schemaPath: "#/properties/temporal.namespace_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["temporal.namespace_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err381];
        } else {
          vErrors.push(err381);
        }
        errors++;
      }
    }
    if (data["evidence.commit_timeout"] !== undefined) {
      let data156 = data["evidence.commit_timeout"];
      const _errs397 = errors;
      let valid99 = false;
      let passing10 = null;
      const _errs398 = errors;
      if (typeof data156 === "string") {
        if (!pattern13.test(data156)) {
          const err382 = {
            instancePath: instancePath + "/evidence.commit_timeout",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err382];
          } else {
            vErrors.push(err382);
          }
          errors++;
        }
      } else {
        const err383 = {
          instancePath: instancePath + "/evidence.commit_timeout",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err383];
        } else {
          vErrors.push(err383);
        }
        errors++;
      }
      var _valid10 = _errs398 === errors;
      if (_valid10) {
        valid99 = true;
        passing10 = 0;
      }
      const _errs401 = errors;
      if (data156 !== null) {
        const err384 = {
          instancePath: instancePath + "/evidence.commit_timeout",
          schemaPath: "#/properties/evidence.commit_timeout/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err384];
        } else {
          vErrors.push(err384);
        }
        errors++;
      }
      var _valid10 = _errs401 === errors;
      if (_valid10 && valid99) {
        valid99 = false;
        passing10 = [passing10, 1];
      } else {
        if (_valid10) {
          valid99 = true;
          passing10 = 1;
        }
      }
      if (!valid99) {
        const err385 = {
          instancePath: instancePath + "/evidence.commit_timeout",
          schemaPath: "#/properties/evidence.commit_timeout/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing10 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err385];
        } else {
          vErrors.push(err385);
        }
        errors++;
      } else {
        errors = _errs397;
        if (vErrors !== null) {
          if (_errs397) {
            vErrors.length = _errs397;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["evidence.journal.max_bytes"] !== undefined) {
      let data157 = data["evidence.journal.max_bytes"];
      if (!(typeof data157 == "number" && !(data157 % 1) && !isNaN(data157) && isFinite(data157)) && data157 !== null) {
        const err386 = {
          instancePath: instancePath + "/evidence.journal.max_bytes",
          schemaPath: "#/properties/evidence.journal.max_bytes/type",
          keyword: "type",
          params: { type: schema31.properties["evidence.journal.max_bytes"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err386];
        } else {
          vErrors.push(err386);
        }
        errors++;
      }
      if (typeof data157 == "number" && isFinite(data157)) {
        if (data157 > 9007199254740991 || isNaN(data157)) {
          const err387 = {
            instancePath: instancePath + "/evidence.journal.max_bytes",
            schemaPath: "#/properties/evidence.journal.max_bytes/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err387];
          } else {
            vErrors.push(err387);
          }
          errors++;
        }
        if (data157 < 1 || isNaN(data157)) {
          const err388 = {
            instancePath: instancePath + "/evidence.journal.max_bytes",
            schemaPath: "#/properties/evidence.journal.max_bytes/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err388];
          } else {
            vErrors.push(err388);
          }
          errors++;
        }
      }
    }
    if (data["evidence.journal.ingest_interval"] !== undefined) {
      let data158 = data["evidence.journal.ingest_interval"];
      const _errs406 = errors;
      let valid101 = false;
      let passing11 = null;
      const _errs407 = errors;
      if (typeof data158 === "string") {
        if (!pattern13.test(data158)) {
          const err389 = {
            instancePath: instancePath + "/evidence.journal.ingest_interval",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err389];
          } else {
            vErrors.push(err389);
          }
          errors++;
        }
      } else {
        const err390 = {
          instancePath: instancePath + "/evidence.journal.ingest_interval",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err390];
        } else {
          vErrors.push(err390);
        }
        errors++;
      }
      var _valid11 = _errs407 === errors;
      if (_valid11) {
        valid101 = true;
        passing11 = 0;
      }
      const _errs410 = errors;
      if (data158 !== null) {
        const err391 = {
          instancePath: instancePath + "/evidence.journal.ingest_interval",
          schemaPath: "#/properties/evidence.journal.ingest_interval/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err391];
        } else {
          vErrors.push(err391);
        }
        errors++;
      }
      var _valid11 = _errs410 === errors;
      if (_valid11 && valid101) {
        valid101 = false;
        passing11 = [passing11, 1];
      } else {
        if (_valid11) {
          valid101 = true;
          passing11 = 1;
        }
      }
      if (!valid101) {
        const err392 = {
          instancePath: instancePath + "/evidence.journal.ingest_interval",
          schemaPath: "#/properties/evidence.journal.ingest_interval/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing11 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err392];
        } else {
          vErrors.push(err392);
        }
        errors++;
      } else {
        errors = _errs406;
        if (vErrors !== null) {
          if (_errs406) {
            vErrors.length = _errs406;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["reconcile.interval"] !== undefined) {
      let data159 = data["reconcile.interval"];
      const _errs413 = errors;
      let valid103 = false;
      let passing12 = null;
      const _errs414 = errors;
      if (typeof data159 === "string") {
        if (!pattern26.test(data159)) {
          const err393 = {
            instancePath: instancePath + "/reconcile.interval",
            schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
            },
            message:
              'must match pattern "' +
              "^([1-9][0-9]{3,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err393];
          } else {
            vErrors.push(err393);
          }
          errors++;
        }
      } else {
        const err394 = {
          instancePath: instancePath + "/reconcile.interval",
          schemaPath: "urn:factory:common:ScheduleDuration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err394];
        } else {
          vErrors.push(err394);
        }
        errors++;
      }
      var _valid12 = _errs414 === errors;
      if (_valid12) {
        valid103 = true;
        passing12 = 0;
      }
      const _errs417 = errors;
      if (data159 !== null) {
        const err395 = {
          instancePath: instancePath + "/reconcile.interval",
          schemaPath: "#/properties/reconcile.interval/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err395];
        } else {
          vErrors.push(err395);
        }
        errors++;
      }
      var _valid12 = _errs417 === errors;
      if (_valid12 && valid103) {
        valid103 = false;
        passing12 = [passing12, 1];
      } else {
        if (_valid12) {
          valid103 = true;
          passing12 = 1;
        }
      }
      if (!valid103) {
        const err396 = {
          instancePath: instancePath + "/reconcile.interval",
          schemaPath: "#/properties/reconcile.interval/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing12 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err396];
        } else {
          vErrors.push(err396);
        }
        errors++;
      } else {
        errors = _errs413;
        if (vErrors !== null) {
          if (_errs413) {
            vErrors.length = _errs413;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["recovery.boot_deadline"] !== undefined) {
      let data160 = data["recovery.boot_deadline"];
      const _errs420 = errors;
      let valid105 = false;
      let passing13 = null;
      const _errs421 = errors;
      if (typeof data160 === "string") {
        if (!pattern13.test(data160)) {
          const err397 = {
            instancePath: instancePath + "/recovery.boot_deadline",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err397];
          } else {
            vErrors.push(err397);
          }
          errors++;
        }
      } else {
        const err398 = {
          instancePath: instancePath + "/recovery.boot_deadline",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err398];
        } else {
          vErrors.push(err398);
        }
        errors++;
      }
      var _valid13 = _errs421 === errors;
      if (_valid13) {
        valid105 = true;
        passing13 = 0;
      }
      const _errs424 = errors;
      if (data160 !== null) {
        const err399 = {
          instancePath: instancePath + "/recovery.boot_deadline",
          schemaPath: "#/properties/recovery.boot_deadline/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err399];
        } else {
          vErrors.push(err399);
        }
        errors++;
      }
      var _valid13 = _errs424 === errors;
      if (_valid13 && valid105) {
        valid105 = false;
        passing13 = [passing13, 1];
      } else {
        if (_valid13) {
          valid105 = true;
          passing13 = 1;
        }
      }
      if (!valid105) {
        const err400 = {
          instancePath: instancePath + "/recovery.boot_deadline",
          schemaPath: "#/properties/recovery.boot_deadline/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing13 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err400];
        } else {
          vErrors.push(err400);
        }
        errors++;
      } else {
        errors = _errs420;
        if (vErrors !== null) {
          if (_errs420) {
            vErrors.length = _errs420;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["outbox.relay_interval"] !== undefined) {
      let data161 = data["outbox.relay_interval"];
      const _errs427 = errors;
      let valid107 = false;
      let passing14 = null;
      const _errs428 = errors;
      if (typeof data161 === "string") {
        if (!pattern13.test(data161)) {
          const err401 = {
            instancePath: instancePath + "/outbox.relay_interval",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err401];
          } else {
            vErrors.push(err401);
          }
          errors++;
        }
      } else {
        const err402 = {
          instancePath: instancePath + "/outbox.relay_interval",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err402];
        } else {
          vErrors.push(err402);
        }
        errors++;
      }
      var _valid14 = _errs428 === errors;
      if (_valid14) {
        valid107 = true;
        passing14 = 0;
      }
      const _errs431 = errors;
      if (data161 !== null) {
        const err403 = {
          instancePath: instancePath + "/outbox.relay_interval",
          schemaPath: "#/properties/outbox.relay_interval/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err403];
        } else {
          vErrors.push(err403);
        }
        errors++;
      }
      var _valid14 = _errs431 === errors;
      if (_valid14 && valid107) {
        valid107 = false;
        passing14 = [passing14, 1];
      } else {
        if (_valid14) {
          valid107 = true;
          passing14 = 1;
        }
      }
      if (!valid107) {
        const err404 = {
          instancePath: instancePath + "/outbox.relay_interval",
          schemaPath: "#/properties/outbox.relay_interval/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing14 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err404];
        } else {
          vErrors.push(err404);
        }
        errors++;
      } else {
        errors = _errs427;
        if (vErrors !== null) {
          if (_errs427) {
            vErrors.length = _errs427;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["outbox.stale_after"] !== undefined) {
      let data162 = data["outbox.stale_after"];
      const _errs434 = errors;
      let valid109 = false;
      let passing15 = null;
      const _errs435 = errors;
      if (typeof data162 === "string") {
        if (!pattern13.test(data162)) {
          const err405 = {
            instancePath: instancePath + "/outbox.stale_after",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err405];
          } else {
            vErrors.push(err405);
          }
          errors++;
        }
      } else {
        const err406 = {
          instancePath: instancePath + "/outbox.stale_after",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err406];
        } else {
          vErrors.push(err406);
        }
        errors++;
      }
      var _valid15 = _errs435 === errors;
      if (_valid15) {
        valid109 = true;
        passing15 = 0;
      }
      const _errs438 = errors;
      if (data162 !== null) {
        const err407 = {
          instancePath: instancePath + "/outbox.stale_after",
          schemaPath: "#/properties/outbox.stale_after/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err407];
        } else {
          vErrors.push(err407);
        }
        errors++;
      }
      var _valid15 = _errs438 === errors;
      if (_valid15 && valid109) {
        valid109 = false;
        passing15 = [passing15, 1];
      } else {
        if (_valid15) {
          valid109 = true;
          passing15 = 1;
        }
      }
      if (!valid109) {
        const err408 = {
          instancePath: instancePath + "/outbox.stale_after",
          schemaPath: "#/properties/outbox.stale_after/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing15 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err408];
        } else {
          vErrors.push(err408);
        }
        errors++;
      } else {
        errors = _errs434;
        if (vErrors !== null) {
          if (_errs434) {
            vErrors.length = _errs434;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["outbox.retention"] !== undefined) {
      let data163 = data["outbox.retention"];
      const _errs441 = errors;
      let valid111 = false;
      let passing16 = null;
      const _errs442 = errors;
      if (typeof data163 === "string") {
        if (!pattern13.test(data163)) {
          const err409 = {
            instancePath: instancePath + "/outbox.retention",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err409];
          } else {
            vErrors.push(err409);
          }
          errors++;
        }
      } else {
        const err410 = {
          instancePath: instancePath + "/outbox.retention",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err410];
        } else {
          vErrors.push(err410);
        }
        errors++;
      }
      var _valid16 = _errs442 === errors;
      if (_valid16) {
        valid111 = true;
        passing16 = 0;
      }
      const _errs445 = errors;
      if (data163 !== null) {
        const err411 = {
          instancePath: instancePath + "/outbox.retention",
          schemaPath: "#/properties/outbox.retention/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err411];
        } else {
          vErrors.push(err411);
        }
        errors++;
      }
      var _valid16 = _errs445 === errors;
      if (_valid16 && valid111) {
        valid111 = false;
        passing16 = [passing16, 1];
      } else {
        if (_valid16) {
          valid111 = true;
          passing16 = 1;
        }
      }
      if (!valid111) {
        const err412 = {
          instancePath: instancePath + "/outbox.retention",
          schemaPath: "#/properties/outbox.retention/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing16 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err412];
        } else {
          vErrors.push(err412);
        }
        errors++;
      } else {
        errors = _errs441;
        if (vErrors !== null) {
          if (_errs441) {
            vErrors.length = _errs441;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["retention.transcripts"] !== undefined) {
      let data164 = data["retention.transcripts"];
      const _errs448 = errors;
      let valid113 = false;
      let passing17 = null;
      const _errs449 = errors;
      if (typeof data164 === "string") {
        if (!pattern13.test(data164)) {
          const err413 = {
            instancePath: instancePath + "/retention.transcripts",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err413];
          } else {
            vErrors.push(err413);
          }
          errors++;
        }
      } else {
        const err414 = {
          instancePath: instancePath + "/retention.transcripts",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err414];
        } else {
          vErrors.push(err414);
        }
        errors++;
      }
      var _valid17 = _errs449 === errors;
      if (_valid17) {
        valid113 = true;
        passing17 = 0;
      }
      const _errs452 = errors;
      if (data164 !== null) {
        const err415 = {
          instancePath: instancePath + "/retention.transcripts",
          schemaPath: "#/properties/retention.transcripts/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err415];
        } else {
          vErrors.push(err415);
        }
        errors++;
      }
      var _valid17 = _errs452 === errors;
      if (_valid17 && valid113) {
        valid113 = false;
        passing17 = [passing17, 1];
      } else {
        if (_valid17) {
          valid113 = true;
          passing17 = 1;
        }
      }
      if (!valid113) {
        const err416 = {
          instancePath: instancePath + "/retention.transcripts",
          schemaPath: "#/properties/retention.transcripts/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing17 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err416];
        } else {
          vErrors.push(err416);
        }
        errors++;
      } else {
        errors = _errs448;
        if (vErrors !== null) {
          if (_errs448) {
            vErrors.length = _errs448;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["retention.summaries"] !== undefined) {
      let data165 = data["retention.summaries"];
      if (typeof data165 !== "string" && data165 !== null) {
        const err417 = {
          instancePath: instancePath + "/retention.summaries",
          schemaPath: "#/properties/retention.summaries/type",
          keyword: "type",
          params: { type: schema31.properties["retention.summaries"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err417];
        } else {
          vErrors.push(err417);
        }
        errors++;
      }
      if (typeof data165 === "string") {
        if (!pattern62.test(data165)) {
          const err418 = {
            instancePath: instancePath + "/retention.summaries",
            schemaPath: "#/properties/retention.summaries/pattern",
            keyword: "pattern",
            params: { pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
            message: 'must match pattern "' + "^(forever|[0-9]+(ms|s|m|h|d|mo))$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err418];
          } else {
            vErrors.push(err418);
          }
          errors++;
        }
      }
    }
    if (data["observability.capture_content"] !== undefined) {
      let data166 = data["observability.capture_content"];
      if (typeof data166 !== "boolean" && data166 !== null) {
        const err419 = {
          instancePath: instancePath + "/observability.capture_content",
          schemaPath: "#/properties/observability.capture_content/type",
          keyword: "type",
          params: { type: schema31.properties["observability.capture_content"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err419];
        } else {
          vErrors.push(err419);
        }
        errors++;
      }
    }
    if (data["observability.trace_retention"] !== undefined) {
      let data167 = data["observability.trace_retention"];
      const _errs459 = errors;
      let valid115 = false;
      let passing18 = null;
      const _errs460 = errors;
      if (typeof data167 === "string") {
        if (!pattern13.test(data167)) {
          const err420 = {
            instancePath: instancePath + "/observability.trace_retention",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err420];
          } else {
            vErrors.push(err420);
          }
          errors++;
        }
      } else {
        const err421 = {
          instancePath: instancePath + "/observability.trace_retention",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err421];
        } else {
          vErrors.push(err421);
        }
        errors++;
      }
      var _valid18 = _errs460 === errors;
      if (_valid18) {
        valid115 = true;
        passing18 = 0;
      }
      const _errs463 = errors;
      if (data167 !== null) {
        const err422 = {
          instancePath: instancePath + "/observability.trace_retention",
          schemaPath: "#/properties/observability.trace_retention/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err422];
        } else {
          vErrors.push(err422);
        }
        errors++;
      }
      var _valid18 = _errs463 === errors;
      if (_valid18 && valid115) {
        valid115 = false;
        passing18 = [passing18, 1];
      } else {
        if (_valid18) {
          valid115 = true;
          passing18 = 1;
        }
      }
      if (!valid115) {
        const err423 = {
          instancePath: instancePath + "/observability.trace_retention",
          schemaPath: "#/properties/observability.trace_retention/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing18 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err423];
        } else {
          vErrors.push(err423);
        }
        errors++;
      } else {
        errors = _errs459;
        if (vErrors !== null) {
          if (_errs459) {
            vErrors.length = _errs459;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["usage.quota.stale_after"] !== undefined) {
      let data168 = data["usage.quota.stale_after"];
      const _errs466 = errors;
      let valid117 = false;
      let passing19 = null;
      const _errs467 = errors;
      if (typeof data168 === "string") {
        if (!pattern13.test(data168)) {
          const err424 = {
            instancePath: instancePath + "/usage.quota.stale_after",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err424];
          } else {
            vErrors.push(err424);
          }
          errors++;
        }
      } else {
        const err425 = {
          instancePath: instancePath + "/usage.quota.stale_after",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err425];
        } else {
          vErrors.push(err425);
        }
        errors++;
      }
      var _valid19 = _errs467 === errors;
      if (_valid19) {
        valid117 = true;
        passing19 = 0;
      }
      const _errs470 = errors;
      if (data168 !== null) {
        const err426 = {
          instancePath: instancePath + "/usage.quota.stale_after",
          schemaPath: "#/properties/usage.quota.stale_after/oneOf/1/type",
          keyword: "type",
          params: { type: "null" },
          message: "must be null",
        };
        if (vErrors === null) {
          vErrors = [err426];
        } else {
          vErrors.push(err426);
        }
        errors++;
      }
      var _valid19 = _errs470 === errors;
      if (_valid19 && valid117) {
        valid117 = false;
        passing19 = [passing19, 1];
      } else {
        if (_valid19) {
          valid117 = true;
          passing19 = 1;
        }
      }
      if (!valid117) {
        const err427 = {
          instancePath: instancePath + "/usage.quota.stale_after",
          schemaPath: "#/properties/usage.quota.stale_after/oneOf",
          keyword: "oneOf",
          params: { passingSchemas: passing19 },
          message: "must match exactly one schema in oneOf",
        };
        if (vErrors === null) {
          vErrors = [err427];
        } else {
          vErrors.push(err427);
        }
        errors++;
      } else {
        errors = _errs466;
        if (vErrors !== null) {
          if (_errs466) {
            vErrors.length = _errs466;
          } else {
            vErrors = null;
          }
        }
      }
    }
    if (data["ledger.chain"] !== undefined) {
      let data169 = data["ledger.chain"];
      if (typeof data169 !== "string" && data169 !== null) {
        const err428 = {
          instancePath: instancePath + "/ledger.chain",
          schemaPath: "#/properties/ledger.chain/type",
          keyword: "type",
          params: { type: schema31.properties["ledger.chain"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err428];
        } else {
          vErrors.push(err428);
        }
        errors++;
      }
      if (!(data169 === "off" || data169 === "on" || data169 === null)) {
        const err429 = {
          instancePath: instancePath + "/ledger.chain",
          schemaPath: "#/properties/ledger.chain/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties["ledger.chain"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err429];
        } else {
          vErrors.push(err429);
        }
        errors++;
      }
    }
    if (data["artifacts.root"] !== undefined) {
      let data170 = data["artifacts.root"];
      if (typeof data170 !== "string" && data170 !== null) {
        const err430 = {
          instancePath: instancePath + "/artifacts.root",
          schemaPath: "#/properties/artifacts.root/type",
          keyword: "type",
          params: { type: schema31.properties["artifacts.root"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err430];
        } else {
          vErrors.push(err430);
        }
        errors++;
      }
      if (typeof data170 === "string") {
        if (func2(data170) < 1) {
          const err431 = {
            instancePath: instancePath + "/artifacts.root",
            schemaPath: "#/properties/artifacts.root/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err431];
          } else {
            vErrors.push(err431);
          }
          errors++;
        }
      }
    }
    if (data["decide.local.endpoint"] !== undefined) {
      let data171 = data["decide.local.endpoint"];
      if (typeof data171 !== "string" && data171 !== null) {
        const err432 = {
          instancePath: instancePath + "/decide.local.endpoint",
          schemaPath: "#/properties/decide.local.endpoint/type",
          keyword: "type",
          params: { type: schema31.properties["decide.local.endpoint"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err432];
        } else {
          vErrors.push(err432);
        }
        errors++;
      }
      if (typeof data171 === "string") {
        if (!pattern65.test(data171)) {
          const err433 = {
            instancePath: instancePath + "/decide.local.endpoint",
            schemaPath: "#/properties/decide.local.endpoint/pattern",
            keyword: "pattern",
            params: { pattern: "^https?://[^\\s]+$" },
            message: 'must match pattern "' + "^https?://[^\\s]+$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err433];
          } else {
            vErrors.push(err433);
          }
          errors++;
        }
      }
    }
    if (data["decide.local.model"] !== undefined) {
      let data172 = data["decide.local.model"];
      if (typeof data172 !== "string" && data172 !== null) {
        const err434 = {
          instancePath: instancePath + "/decide.local.model",
          schemaPath: "#/properties/decide.local.model/type",
          keyword: "type",
          params: { type: schema31.properties["decide.local.model"].type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err434];
        } else {
          vErrors.push(err434);
        }
        errors++;
      }
      if (typeof data172 === "string") {
        if (func2(data172) < 1) {
          const err435 = {
            instancePath: instancePath + "/decide.local.model",
            schemaPath: "#/properties/decide.local.model/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err435];
          } else {
            vErrors.push(err435);
          }
          errors++;
        }
      }
    }
    if (data["decide.chains.{kind}"] !== undefined) {
      let data173 = data["decide.chains.{kind}"];
      if (data173 && typeof data173 == "object" && !Array.isArray(data173)) {
        for (const key29 in data173) {
          if (!pattern5.test(key29)) {
            const err436 = {
              instancePath: instancePath + "/decide.chains.{kind}",
              schemaPath: "#/properties/decide.chains.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key29 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err436];
            } else {
              vErrors.push(err436);
            }
            errors++;
          }
        }
        for (const key30 in data173) {
          if (pattern5.test(key30)) {
            let data174 = data173[key30];
            if (!Array.isArray(data174) && data174 !== null) {
              const err437 = {
                instancePath: instancePath + "/decide.chains.{kind}/" + key30.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["decide.chains.{kind}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be array,null",
              };
              if (vErrors === null) {
                vErrors = [err437];
              } else {
                vErrors.push(err437);
              }
              errors++;
            }
            if (Array.isArray(data174)) {
              const len16 = data174.length;
              for (let i29 = 0; i29 < len16; i29++) {
                let data175 = data174[i29];
                if (typeof data175 === "string") {
                  if (!pattern12.test(data175)) {
                    const err438 = {
                      instancePath:
                        instancePath +
                        "/decide.chains.{kind}/" +
                        key30.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/" +
                        i29,
                      schemaPath:
                        "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err438];
                    } else {
                      vErrors.push(err438);
                    }
                    errors++;
                  }
                } else {
                  const err439 = {
                    instancePath:
                      instancePath +
                      "/decide.chains.{kind}/" +
                      key30.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/" +
                      i29,
                    schemaPath:
                      "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err439];
                  } else {
                    vErrors.push(err439);
                  }
                  errors++;
                }
              }
            }
          }
        }
      } else {
        const err440 = {
          instancePath: instancePath + "/decide.chains.{kind}",
          schemaPath: "#/properties/decide.chains.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err440];
        } else {
          vErrors.push(err440);
        }
        errors++;
      }
    }
    if (data["decide.thresholds.{kind}"] !== undefined) {
      let data176 = data["decide.thresholds.{kind}"];
      if (data176 && typeof data176 == "object" && !Array.isArray(data176)) {
        for (const key31 in data176) {
          if (!pattern5.test(key31)) {
            const err441 = {
              instancePath: instancePath + "/decide.thresholds.{kind}",
              schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key31 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err441];
            } else {
              vErrors.push(err441);
            }
            errors++;
          }
        }
        for (const key32 in data176) {
          if (pattern5.test(key32)) {
            let data177 = data176[key32];
            if (!(typeof data177 == "number" && isFinite(data177)) && data177 !== null) {
              const err442 = {
                instancePath:
                  instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: {
                  type: schema31.properties["decide.thresholds.{kind}"].patternProperties[
                    "^(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                  ].type,
                },
                message: "must be number,null",
              };
              if (vErrors === null) {
                vErrors = [err442];
              } else {
                vErrors.push(err442);
              }
              errors++;
            }
            if (typeof data177 == "number" && isFinite(data177)) {
              if (data177 > 1 || isNaN(data177)) {
                const err443 = {
                  instancePath:
                    instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 1 },
                  message: "must be <= 1",
                };
                if (vErrors === null) {
                  vErrors = [err443];
                } else {
                  vErrors.push(err443);
                }
                errors++;
              }
              if (data177 < 0 || isNaN(data177)) {
                const err444 = {
                  instancePath:
                    instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err444];
                } else {
                  vErrors.push(err444);
                }
                errors++;
              }
            }
          }
        }
      } else {
        const err445 = {
          instancePath: instancePath + "/decide.thresholds.{kind}",
          schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err445];
        } else {
          vErrors.push(err445);
        }
        errors++;
      }
    }
    if (data["decide.ship_gate.quorum_voters"] !== undefined) {
      let data178 = data["decide.ship_gate.quorum_voters"];
      if (!(typeof data178 == "number" && !(data178 % 1) && !isNaN(data178) && isFinite(data178)) && data178 !== null) {
        const err446 = {
          instancePath: instancePath + "/decide.ship_gate.quorum_voters",
          schemaPath: "#/properties/decide.ship_gate.quorum_voters/type",
          keyword: "type",
          params: { type: schema31.properties["decide.ship_gate.quorum_voters"].type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err446];
        } else {
          vErrors.push(err446);
        }
        errors++;
      }
      if (typeof data178 == "number" && isFinite(data178)) {
        if (data178 > 9007199254740991 || isNaN(data178)) {
          const err447 = {
            instancePath: instancePath + "/decide.ship_gate.quorum_voters",
            schemaPath: "#/properties/decide.ship_gate.quorum_voters/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err447];
          } else {
            vErrors.push(err447);
          }
          errors++;
        }
        if (data178 < 1 || isNaN(data178)) {
          const err448 = {
            instancePath: instancePath + "/decide.ship_gate.quorum_voters",
            schemaPath: "#/properties/decide.ship_gate.quorum_voters/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err448];
          } else {
            vErrors.push(err448);
          }
          errors++;
        }
      }
    }
    if (data["auth.allow_token_in_sandbox.claude"] !== undefined) {
      let data179 = data["auth.allow_token_in_sandbox.claude"];
      if (typeof data179 !== "boolean" && data179 !== null) {
        const err449 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.claude",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.claude/type",
          keyword: "type",
          params: { type: schema31.properties["auth.allow_token_in_sandbox.claude"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err449];
        } else {
          vErrors.push(err449);
        }
        errors++;
      }
    }
    if (data["auth.allow_token_in_sandbox.codex"] !== undefined) {
      let data180 = data["auth.allow_token_in_sandbox.codex"];
      if (typeof data180 !== "boolean" && data180 !== null) {
        const err450 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.codex",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.codex/type",
          keyword: "type",
          params: { type: schema31.properties["auth.allow_token_in_sandbox.codex"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err450];
        } else {
          vErrors.push(err450);
        }
        errors++;
      }
    }
    if (data["auth.allow_token_in_sandbox.agy"] !== undefined) {
      let data181 = data["auth.allow_token_in_sandbox.agy"];
      if (typeof data181 !== "boolean" && data181 !== null) {
        const err451 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.agy",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.agy/type",
          keyword: "type",
          params: { type: schema31.properties["auth.allow_token_in_sandbox.agy"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err451];
        } else {
          vErrors.push(err451);
        }
        errors++;
      }
    }
    if (data["decide.hosted.enabled"] !== undefined) {
      let data182 = data["decide.hosted.enabled"];
      if (typeof data182 !== "boolean" && data182 !== null) {
        const err452 = {
          instancePath: instancePath + "/decide.hosted.enabled",
          schemaPath: "#/properties/decide.hosted.enabled/type",
          keyword: "type",
          params: { type: schema31.properties["decide.hosted.enabled"].type },
          message: "must be boolean,null",
        };
        if (vErrors === null) {
          vErrors = [err452];
        } else {
          vErrors.push(err452);
        }
        errors++;
      }
    }
    if (data["policy.widen.{ruleId}"] !== undefined) {
      let data183 = data["policy.widen.{ruleId}"];
      if (data183 && typeof data183 == "object" && !Array.isArray(data183)) {
        for (const key33 in data183) {
          if (!pattern5.test(key33)) {
            const err453 = {
              instancePath: instancePath + "/policy.widen.{ruleId}",
              schemaPath: "#/properties/policy.widen.%7BruleId%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key33 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err453];
            } else {
              vErrors.push(err453);
            }
            errors++;
          }
        }
        for (const key34 in data183) {
          if (pattern5.test(key34)) {
            let data184 = data183[key34];
            const _errs506 = errors;
            let valid124 = false;
            let passing20 = null;
            const _errs507 = errors;
            if (
              !validate23(data184, {
                instancePath: instancePath + "/policy.widen.{ruleId}/" + key34.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data183,
                parentDataProperty: key34,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
              errors = vErrors.length;
            }
            var _valid20 = _errs507 === errors;
            if (_valid20) {
              valid124 = true;
              passing20 = 0;
            }
            const _errs508 = errors;
            if (data184 !== null) {
              const err454 = {
                instancePath: instancePath + "/policy.widen.{ruleId}/" + key34.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/policy.widen.%7BruleId%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/oneOf/1/type",
                keyword: "type",
                params: { type: "null" },
                message: "must be null",
              };
              if (vErrors === null) {
                vErrors = [err454];
              } else {
                vErrors.push(err454);
              }
              errors++;
            }
            var _valid20 = _errs508 === errors;
            if (_valid20 && valid124) {
              valid124 = false;
              passing20 = [passing20, 1];
            } else {
              if (_valid20) {
                valid124 = true;
                passing20 = 1;
              }
            }
            if (!valid124) {
              const err455 = {
                instancePath: instancePath + "/policy.widen.{ruleId}/" + key34.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/policy.widen.%7BruleId%7D/patternProperties/%5E(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/oneOf",
                keyword: "oneOf",
                params: { passingSchemas: passing20 },
                message: "must match exactly one schema in oneOf",
              };
              if (vErrors === null) {
                vErrors = [err455];
              } else {
                vErrors.push(err455);
              }
              errors++;
            } else {
              errors = _errs506;
              if (vErrors !== null) {
                if (_errs506) {
                  vErrors.length = _errs506;
                } else {
                  vErrors = null;
                }
              }
            }
          }
        }
      } else {
        const err456 = {
          instancePath: instancePath + "/policy.widen.{ruleId}",
          schemaPath: "#/properties/policy.widen.%7BruleId%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err456];
        } else {
          vErrors.push(err456);
        }
        errors++;
      }
    }
  } else {
    const err457 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err457];
    } else {
      vErrors.push(err457);
    }
    errors++;
  }
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForMachine = validate25;
const schema98 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForMachine:1",
  title: "SettingsPatchForMachine",
  description:
    "A change to the machine layer: only keys whose max_layer is machine or above (and min_layer, if set, at or below), and no policy key; null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "project.skills.follow",
      "project.skills.source",
      "runtime.resolve_at",
      "project.work_types.{id}.pack_version",
      "pack.work_type.{id}.migrate_in_flight",
      "promotion.strategy.{kind}",
      "machine.release.channel",
      "project.release.allow_canary",
      "user.release.canary_scope",
      "user.release.promote_after",
      "user.release.rollback_on",
      "user.release.auto_rollback",
      "user.release.max_live_builds",
      "user.evals.schedule",
      "providers.cli_update_cadence",
      "contracts.supported_majors",
      "machine.parallelism.max_sessions",
      "machine.parallelism.provider.claude",
      "machine.parallelism.provider.codex",
      "machine.parallelism.provider.agy",
      "machine.concurrency.communicator_reserve",
      "user.parallelism.global_max",
      "project.parallelism.max_sessions",
      "project.parallelism.per_item",
      "leases.max_wait_hold",
      "items.max_lineage_depth",
      "work_type.{id}.loop_caps.{edge}",
      "limits.max_transitions",
      "poc.box_action",
      "poc.time_box",
      "bug.needs_info.auto_close_after",
      "intake.self_improvement.enabled",
      "project.intake.untrusted_comments",
      "project.missing_credential.route",
      "project.release.on_partial",
      "project.incident.auto_rollback",
      "run.turns_per_history",
      "run.idle_sandbox_ttl",
      "run.max_recoveries",
      "run.on_backbone_unavailable",
      "item.history_soft_limit",
      "pack.runs.resume_policy",
      "channel.delivery",
      "redirect_on_dead_addressee",
      "channel.ask_deadline",
      "channel.spawn_on_ask",
      "project.channel.steer_from_roles",
      "project.steer.verify",
      "project.steer.on_violation",
      "user.attach.default_mode",
      "project.attach.interactive_allowed",
      "machine.attach.transport",
      "user.communication.steer_confirm",
      "communicator.live_checkin",
      "spend.warn_thresholds",
      "spend.hard_cap",
      "session.skills",
      "check_in.triggers",
      "human_step.remind_schedule",
      "machine.providers.claude.cli_version",
      "machine.providers.codex.cli_version",
      "machine.providers.agy.cli_version",
      "machine.providers.claude.self_test",
      "machine.providers.codex.self_test",
      "machine.providers.agy.self_test",
      "machine.providers.claude",
      "machine.providers.codex",
      "machine.providers.agy",
      "machine.capabilities",
      "user.model_profiles.{id}",
      "project.bindings.{role}",
      "project.bindings.removal_mode",
      "failover.wait_under",
      "failover.on_exhausted",
      "project.placement",
      "temporal.namespace_mode",
      "evidence.commit_timeout",
      "evidence.journal.max_bytes",
      "evidence.journal.ingest_interval",
      "reconcile.interval",
      "recovery.boot_deadline",
      "outbox.relay_interval",
      "outbox.stale_after",
      "outbox.retention",
      "retention.transcripts",
      "retention.summaries",
      "observability.capture_content",
      "observability.trace_retention",
      "usage.quota.stale_after",
      "ledger.chain",
      "artifacts.root",
      "decide.local.endpoint",
      "decide.local.model",
      "decide.chains.{kind}",
      "decide.thresholds.{kind}",
      "decide.ship_gate.quorum_voters",
      "auth.allow_token_in_sandbox.claude",
      "auth.allow_token_in_sandbox.codex",
      "auth.allow_token_in_sandbox.agy",
      "decide.hosted.enabled",
    ],
  },
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForMachine:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate25.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "project.skills.follow" ||
          key0 === "project.skills.source" ||
          key0 === "runtime.resolve_at" ||
          key0 === "project.work_types.{id}.pack_version" ||
          key0 === "pack.work_type.{id}.migrate_in_flight" ||
          key0 === "promotion.strategy.{kind}" ||
          key0 === "machine.release.channel" ||
          key0 === "project.release.allow_canary" ||
          key0 === "user.release.canary_scope" ||
          key0 === "user.release.promote_after" ||
          key0 === "user.release.rollback_on" ||
          key0 === "user.release.auto_rollback" ||
          key0 === "user.release.max_live_builds" ||
          key0 === "user.evals.schedule" ||
          key0 === "providers.cli_update_cadence" ||
          key0 === "contracts.supported_majors" ||
          key0 === "machine.parallelism.max_sessions" ||
          key0 === "machine.parallelism.provider.claude" ||
          key0 === "machine.parallelism.provider.codex" ||
          key0 === "machine.parallelism.provider.agy" ||
          key0 === "machine.concurrency.communicator_reserve" ||
          key0 === "user.parallelism.global_max" ||
          key0 === "project.parallelism.max_sessions" ||
          key0 === "project.parallelism.per_item" ||
          key0 === "leases.max_wait_hold" ||
          key0 === "items.max_lineage_depth" ||
          key0 === "work_type.{id}.loop_caps.{edge}" ||
          key0 === "limits.max_transitions" ||
          key0 === "poc.box_action" ||
          key0 === "poc.time_box" ||
          key0 === "bug.needs_info.auto_close_after" ||
          key0 === "intake.self_improvement.enabled" ||
          key0 === "project.intake.untrusted_comments" ||
          key0 === "project.missing_credential.route" ||
          key0 === "project.release.on_partial" ||
          key0 === "project.incident.auto_rollback" ||
          key0 === "run.turns_per_history" ||
          key0 === "run.idle_sandbox_ttl" ||
          key0 === "run.max_recoveries" ||
          key0 === "run.on_backbone_unavailable" ||
          key0 === "item.history_soft_limit" ||
          key0 === "pack.runs.resume_policy" ||
          key0 === "channel.delivery" ||
          key0 === "redirect_on_dead_addressee" ||
          key0 === "channel.ask_deadline" ||
          key0 === "channel.spawn_on_ask" ||
          key0 === "project.channel.steer_from_roles" ||
          key0 === "project.steer.verify" ||
          key0 === "project.steer.on_violation" ||
          key0 === "user.attach.default_mode" ||
          key0 === "project.attach.interactive_allowed" ||
          key0 === "machine.attach.transport" ||
          key0 === "user.communication.steer_confirm" ||
          key0 === "communicator.live_checkin" ||
          key0 === "spend.warn_thresholds" ||
          key0 === "spend.hard_cap" ||
          key0 === "session.skills" ||
          key0 === "check_in.triggers" ||
          key0 === "human_step.remind_schedule" ||
          key0 === "machine.providers.claude.cli_version" ||
          key0 === "machine.providers.codex.cli_version" ||
          key0 === "machine.providers.agy.cli_version" ||
          key0 === "machine.providers.claude.self_test" ||
          key0 === "machine.providers.codex.self_test" ||
          key0 === "machine.providers.agy.self_test" ||
          key0 === "machine.providers.claude" ||
          key0 === "machine.providers.codex" ||
          key0 === "machine.providers.agy" ||
          key0 === "machine.capabilities" ||
          key0 === "user.model_profiles.{id}" ||
          key0 === "project.bindings.{role}" ||
          key0 === "project.bindings.removal_mode" ||
          key0 === "failover.wait_under" ||
          key0 === "failover.on_exhausted" ||
          key0 === "project.placement" ||
          key0 === "temporal.namespace_mode" ||
          key0 === "evidence.commit_timeout" ||
          key0 === "evidence.journal.max_bytes" ||
          key0 === "evidence.journal.ingest_interval" ||
          key0 === "reconcile.interval" ||
          key0 === "recovery.boot_deadline" ||
          key0 === "outbox.relay_interval" ||
          key0 === "outbox.stale_after" ||
          key0 === "outbox.retention" ||
          key0 === "retention.transcripts" ||
          key0 === "retention.summaries" ||
          key0 === "observability.capture_content" ||
          key0 === "observability.trace_retention" ||
          key0 === "usage.quota.stale_after" ||
          key0 === "ledger.chain" ||
          key0 === "artifacts.root" ||
          key0 === "decide.local.endpoint" ||
          key0 === "decide.local.model" ||
          key0 === "decide.chains.{kind}" ||
          key0 === "decide.thresholds.{kind}" ||
          key0 === "decide.ship_gate.quorum_voters" ||
          key0 === "auth.allow_token_in_sandbox.claude" ||
          key0 === "auth.allow_token_in_sandbox.codex" ||
          key0 === "auth.allow_token_in_sandbox.agy" ||
          key0 === "decide.hosted.enabled"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema98.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForProject = validate27;
const schema99 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForProject:1",
  title: "SettingsPatchForProject",
  description:
    "A change to the project layer: only keys whose max_layer is project or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "project.skills.follow",
      "project.skills.source",
      "runtime.resolve_at",
      "project.work_types.{id}.pack_version",
      "pack.work_type.{id}.migrate_in_flight",
      "project.release.allow_canary",
      "user.release.canary_scope",
      "project.parallelism.max_sessions",
      "project.parallelism.per_item",
      "leases.max_wait_hold",
      "items.max_lineage_depth",
      "work_type.{id}.loop_caps.{edge}",
      "limits.max_transitions",
      "poc.box_action",
      "poc.time_box",
      "bug.needs_info.auto_close_after",
      "project.intake.untrusted_comments",
      "project.missing_credential.route",
      "project.release.on_partial",
      "project.incident.auto_rollback",
      "run.turns_per_history",
      "run.idle_sandbox_ttl",
      "run.max_recoveries",
      "run.on_backbone_unavailable",
      "pack.runs.resume_policy",
      "channel.delivery",
      "redirect_on_dead_addressee",
      "channel.ask_deadline",
      "channel.spawn_on_ask",
      "project.channel.steer_from_roles",
      "project.steer.verify",
      "project.steer.on_violation",
      "project.attach.interactive_allowed",
      "communicator.live_checkin",
      "spend.warn_thresholds",
      "spend.hard_cap",
      "session.skills",
      "session.tools",
      "check_in.triggers",
      "human_step.remind_schedule",
      "project.bindings.{role}",
      "project.bindings.removal_mode",
      "failover.wait_under",
      "failover.on_exhausted",
      "project.placement",
      "policy.preset",
      "policy.hard_deny",
      "policy.protected_paths",
      "policy.approval.action_ttl",
      "policy.approval.t2_quorum_allowed",
      "approvals.approver",
      "project.ship_gate.policy",
      "project.boundary",
      "project.trust.sources",
      "taint.pinned_dependencies",
      "ci.tainted_mode",
      "project.ci.runners",
      "research.sensitive_web",
      "research.release.max_bytes",
      "research.trusted_origins",
      "policy.research.mode",
      "secrets.on_detect",
      "project.knowledge.shared_scopes",
      "retention.transcripts",
      "retention.summaries",
      "decide.chains.{kind}",
      "decide.thresholds.{kind}",
      "decide.ship_gate.quorum_voters",
      "policy.widen.{ruleId}",
    ],
  },
};
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForProject:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate27.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "project.skills.follow" ||
          key0 === "project.skills.source" ||
          key0 === "runtime.resolve_at" ||
          key0 === "project.work_types.{id}.pack_version" ||
          key0 === "pack.work_type.{id}.migrate_in_flight" ||
          key0 === "project.release.allow_canary" ||
          key0 === "user.release.canary_scope" ||
          key0 === "project.parallelism.max_sessions" ||
          key0 === "project.parallelism.per_item" ||
          key0 === "leases.max_wait_hold" ||
          key0 === "items.max_lineage_depth" ||
          key0 === "work_type.{id}.loop_caps.{edge}" ||
          key0 === "limits.max_transitions" ||
          key0 === "poc.box_action" ||
          key0 === "poc.time_box" ||
          key0 === "bug.needs_info.auto_close_after" ||
          key0 === "project.intake.untrusted_comments" ||
          key0 === "project.missing_credential.route" ||
          key0 === "project.release.on_partial" ||
          key0 === "project.incident.auto_rollback" ||
          key0 === "run.turns_per_history" ||
          key0 === "run.idle_sandbox_ttl" ||
          key0 === "run.max_recoveries" ||
          key0 === "run.on_backbone_unavailable" ||
          key0 === "pack.runs.resume_policy" ||
          key0 === "channel.delivery" ||
          key0 === "redirect_on_dead_addressee" ||
          key0 === "channel.ask_deadline" ||
          key0 === "channel.spawn_on_ask" ||
          key0 === "project.channel.steer_from_roles" ||
          key0 === "project.steer.verify" ||
          key0 === "project.steer.on_violation" ||
          key0 === "project.attach.interactive_allowed" ||
          key0 === "communicator.live_checkin" ||
          key0 === "spend.warn_thresholds" ||
          key0 === "spend.hard_cap" ||
          key0 === "session.skills" ||
          key0 === "session.tools" ||
          key0 === "check_in.triggers" ||
          key0 === "human_step.remind_schedule" ||
          key0 === "project.bindings.{role}" ||
          key0 === "project.bindings.removal_mode" ||
          key0 === "failover.wait_under" ||
          key0 === "failover.on_exhausted" ||
          key0 === "project.placement" ||
          key0 === "policy.preset" ||
          key0 === "policy.hard_deny" ||
          key0 === "policy.protected_paths" ||
          key0 === "policy.approval.action_ttl" ||
          key0 === "policy.approval.t2_quorum_allowed" ||
          key0 === "approvals.approver" ||
          key0 === "project.ship_gate.policy" ||
          key0 === "project.boundary" ||
          key0 === "project.trust.sources" ||
          key0 === "taint.pinned_dependencies" ||
          key0 === "ci.tainted_mode" ||
          key0 === "project.ci.runners" ||
          key0 === "research.sensitive_web" ||
          key0 === "research.release.max_bytes" ||
          key0 === "research.trusted_origins" ||
          key0 === "policy.research.mode" ||
          key0 === "secrets.on_detect" ||
          key0 === "project.knowledge.shared_scopes" ||
          key0 === "retention.transcripts" ||
          key0 === "retention.summaries" ||
          key0 === "decide.chains.{kind}" ||
          key0 === "decide.thresholds.{kind}" ||
          key0 === "decide.ship_gate.quorum_voters" ||
          key0 === "policy.widen.{ruleId}"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema99.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForRole = validate29;
const schema100 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForRole:1",
  title: "SettingsPatchForRole",
  description:
    "A change to the role layer: only keys whose max_layer is role or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "leases.max_wait_hold",
      "poc.time_box",
      "channel.ask_deadline",
      "session.skills",
      "session.tools",
      "check_in.triggers",
      "project.bindings.{role}",
      "policy.hard_deny",
    ],
  },
};
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForRole:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate29.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "leases.max_wait_hold" ||
          key0 === "poc.time_box" ||
          key0 === "channel.ask_deadline" ||
          key0 === "session.skills" ||
          key0 === "session.tools" ||
          key0 === "check_in.triggers" ||
          key0 === "project.bindings.{role}" ||
          key0 === "policy.hard_deny"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema100.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForSession = validate31;
const schema101 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForSession:1",
  title: "SettingsPatchForSession",
  description:
    "A change to the session layer: only keys whose max_layer is session or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: { enum: ["poc.time_box", "project.bindings.{role}", "policy.hard_deny"] },
};
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForSession:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate31.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (!(key0 === "poc.time_box" || key0 === "project.bindings.{role}" || key0 === "policy.hard_deny")) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema101.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForStage = validate33;
const schema102 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForStage:1",
  title: "SettingsPatchForStage",
  description:
    "A change to the stage layer: only keys whose max_layer is stage or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "leases.max_wait_hold",
      "poc.time_box",
      "channel.ask_deadline",
      "session.skills",
      "session.tools",
      "check_in.triggers",
      "project.bindings.{role}",
      "policy.hard_deny",
    ],
  },
};
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForStage:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate33.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "leases.max_wait_hold" ||
          key0 === "poc.time_box" ||
          key0 === "channel.ask_deadline" ||
          key0 === "session.skills" ||
          key0 === "session.tools" ||
          key0 === "check_in.triggers" ||
          key0 === "project.bindings.{role}" ||
          key0 === "policy.hard_deny"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema102.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForUser = validate35;
const schema103 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForUser:1",
  title: "SettingsPatchForUser",
  description:
    "A change to the user layer: only keys whose max_layer is user or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "project.skills.follow",
      "project.skills.source",
      "runtime.resolve_at",
      "project.work_types.{id}.pack_version",
      "pack.work_type.{id}.migrate_in_flight",
      "promotion.strategy.{kind}",
      "project.release.allow_canary",
      "user.release.canary_scope",
      "user.release.promote_after",
      "user.release.rollback_on",
      "user.release.auto_rollback",
      "user.release.max_live_builds",
      "user.evals.schedule",
      "user.parallelism.global_max",
      "project.parallelism.max_sessions",
      "project.parallelism.per_item",
      "leases.max_wait_hold",
      "items.max_lineage_depth",
      "work_type.{id}.loop_caps.{edge}",
      "limits.max_transitions",
      "poc.box_action",
      "poc.time_box",
      "bug.needs_info.auto_close_after",
      "intake.self_improvement.enabled",
      "project.intake.untrusted_comments",
      "project.missing_credential.route",
      "project.release.on_partial",
      "project.incident.auto_rollback",
      "run.turns_per_history",
      "run.idle_sandbox_ttl",
      "run.max_recoveries",
      "run.on_backbone_unavailable",
      "pack.runs.resume_policy",
      "channel.delivery",
      "redirect_on_dead_addressee",
      "channel.ask_deadline",
      "channel.spawn_on_ask",
      "project.channel.steer_from_roles",
      "project.steer.verify",
      "project.steer.on_violation",
      "user.attach.default_mode",
      "project.attach.interactive_allowed",
      "user.communication.steer_confirm",
      "communicator.live_checkin",
      "spend.warn_thresholds",
      "spend.hard_cap",
      "session.skills",
      "session.tools",
      "check_in.triggers",
      "human_step.remind_schedule",
      "user.model_profiles.{id}",
      "project.bindings.{role}",
      "project.bindings.removal_mode",
      "failover.wait_under",
      "failover.on_exhausted",
      "project.placement",
      "policy.preset",
      "policy.hard_deny",
      "policy.protected_paths",
      "policy.approval.action_ttl",
      "policy.cache_max_age",
      "policy.approval.t2_quorum_allowed",
      "approvals.approver",
      "approvals.structured_facts_model",
      "project.ship_gate.policy",
      "project.boundary",
      "project.trust.sources",
      "taint.pinned_dependencies",
      "ci.tainted_mode",
      "project.ci.runners",
      "research.sensitive_web",
      "research.release.max_bytes",
      "research.trusted_origins",
      "policy.research.mode",
      "secrets.on_detect",
      "project.knowledge.shared_scopes",
      "retention.transcripts",
      "retention.summaries",
      "decide.chains.{kind}",
      "decide.thresholds.{kind}",
      "decide.ship_gate.quorum_voters",
      "auth.allow_token_in_sandbox.claude",
      "auth.allow_token_in_sandbox.codex",
      "auth.allow_token_in_sandbox.agy",
      "decide.hosted.enabled",
    ],
  },
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForUser:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate35.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "project.skills.follow" ||
          key0 === "project.skills.source" ||
          key0 === "runtime.resolve_at" ||
          key0 === "project.work_types.{id}.pack_version" ||
          key0 === "pack.work_type.{id}.migrate_in_flight" ||
          key0 === "promotion.strategy.{kind}" ||
          key0 === "project.release.allow_canary" ||
          key0 === "user.release.canary_scope" ||
          key0 === "user.release.promote_after" ||
          key0 === "user.release.rollback_on" ||
          key0 === "user.release.auto_rollback" ||
          key0 === "user.release.max_live_builds" ||
          key0 === "user.evals.schedule" ||
          key0 === "user.parallelism.global_max" ||
          key0 === "project.parallelism.max_sessions" ||
          key0 === "project.parallelism.per_item" ||
          key0 === "leases.max_wait_hold" ||
          key0 === "items.max_lineage_depth" ||
          key0 === "work_type.{id}.loop_caps.{edge}" ||
          key0 === "limits.max_transitions" ||
          key0 === "poc.box_action" ||
          key0 === "poc.time_box" ||
          key0 === "bug.needs_info.auto_close_after" ||
          key0 === "intake.self_improvement.enabled" ||
          key0 === "project.intake.untrusted_comments" ||
          key0 === "project.missing_credential.route" ||
          key0 === "project.release.on_partial" ||
          key0 === "project.incident.auto_rollback" ||
          key0 === "run.turns_per_history" ||
          key0 === "run.idle_sandbox_ttl" ||
          key0 === "run.max_recoveries" ||
          key0 === "run.on_backbone_unavailable" ||
          key0 === "pack.runs.resume_policy" ||
          key0 === "channel.delivery" ||
          key0 === "redirect_on_dead_addressee" ||
          key0 === "channel.ask_deadline" ||
          key0 === "channel.spawn_on_ask" ||
          key0 === "project.channel.steer_from_roles" ||
          key0 === "project.steer.verify" ||
          key0 === "project.steer.on_violation" ||
          key0 === "user.attach.default_mode" ||
          key0 === "project.attach.interactive_allowed" ||
          key0 === "user.communication.steer_confirm" ||
          key0 === "communicator.live_checkin" ||
          key0 === "spend.warn_thresholds" ||
          key0 === "spend.hard_cap" ||
          key0 === "session.skills" ||
          key0 === "session.tools" ||
          key0 === "check_in.triggers" ||
          key0 === "human_step.remind_schedule" ||
          key0 === "user.model_profiles.{id}" ||
          key0 === "project.bindings.{role}" ||
          key0 === "project.bindings.removal_mode" ||
          key0 === "failover.wait_under" ||
          key0 === "failover.on_exhausted" ||
          key0 === "project.placement" ||
          key0 === "policy.preset" ||
          key0 === "policy.hard_deny" ||
          key0 === "policy.protected_paths" ||
          key0 === "policy.approval.action_ttl" ||
          key0 === "policy.cache_max_age" ||
          key0 === "policy.approval.t2_quorum_allowed" ||
          key0 === "approvals.approver" ||
          key0 === "approvals.structured_facts_model" ||
          key0 === "project.ship_gate.policy" ||
          key0 === "project.boundary" ||
          key0 === "project.trust.sources" ||
          key0 === "taint.pinned_dependencies" ||
          key0 === "ci.tainted_mode" ||
          key0 === "project.ci.runners" ||
          key0 === "research.sensitive_web" ||
          key0 === "research.release.max_bytes" ||
          key0 === "research.trusted_origins" ||
          key0 === "policy.research.mode" ||
          key0 === "secrets.on_detect" ||
          key0 === "project.knowledge.shared_scopes" ||
          key0 === "retention.transcripts" ||
          key0 === "retention.summaries" ||
          key0 === "decide.chains.{kind}" ||
          key0 === "decide.thresholds.{kind}" ||
          key0 === "decide.ship_gate.quorum_voters" ||
          key0 === "auth.allow_token_in_sandbox.claude" ||
          key0 === "auth.allow_token_in_sandbox.codex" ||
          key0 === "auth.allow_token_in_sandbox.agy" ||
          key0 === "decide.hosted.enabled"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema103.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsPatchForWorkType = validate37;
const schema104 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsPatchForWorkType:1",
  title: "SettingsPatchForWorkType",
  description:
    "A change to the work_type layer: only keys whose max_layer is work_type or above (and min_layer, if set, at or below); null unsets a key.",
  type: "object",
  $ref: "urn:factory:settings:SettingsPatch:1",
  propertyNames: {
    enum: [
      "leases.max_wait_hold",
      "poc.time_box",
      "channel.ask_deadline",
      "session.skills",
      "session.tools",
      "check_in.triggers",
      "project.bindings.{role}",
      "policy.hard_deny",
    ],
  },
};
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsPatchForWorkType:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate37.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!validate20(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
    vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
    errors = vErrors.length;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      const _errs1 = errors;
      if (
        !(
          key0 === "leases.max_wait_hold" ||
          key0 === "poc.time_box" ||
          key0 === "channel.ask_deadline" ||
          key0 === "session.skills" ||
          key0 === "session.tools" ||
          key0 === "check_in.triggers" ||
          key0 === "project.bindings.{role}" ||
          key0 === "policy.hard_deny"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/propertyNames/enum",
          keyword: "enum",
          params: { allowedValues: schema104.propertyNames.enum },
          message: "must be equal to one of the allowed values",
          propertyName: key0,
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
      var valid0 = _errs1 === errors;
      if (!valid0) {
        const err1 = {
          instancePath,
          schemaPath: "#/propertyNames",
          keyword: "propertyNames",
          params: { propertyName: key0 },
          message: "property name must be valid",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsWriteCommand = validate39;
const schema105 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsWriteCommand:1",
  title: "SettingsWriteCommand",
  description:
    "A write of one settings layer (settings.write.v1); the patch type follows the layer. Human and client identities only. stepUpProof is required when the patch touches a key with widen gate t3 or t3_citation, privilegedGrantRef when it touches a t3_citation key.",
  type: "object",
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "machine" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForMachine:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "project.skills.source": true },
                        required: ["project.skills.source"],
                      },
                      {
                        type: "object",
                        properties: { "pack.work_type.{id}.migrate_in_flight": true },
                        required: ["pack.work_type.{id}.migrate_in_flight"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.canary_scope": true },
                        required: ["user.release.canary_scope"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.promote_after": true },
                        required: ["user.release.promote_after"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.auto_rollback": true },
                        required: ["user.release.auto_rollback"],
                      },
                      {
                        type: "object",
                        properties: { "intake.self_improvement.enabled": true },
                        required: ["intake.self_improvement.enabled"],
                      },
                      {
                        type: "object",
                        properties: { "project.intake.untrusted_comments": true },
                        required: ["project.intake.untrusted_comments"],
                      },
                      {
                        type: "object",
                        properties: { "project.release.on_partial": true },
                        required: ["project.release.on_partial"],
                      },
                      {
                        type: "object",
                        properties: { "project.incident.auto_rollback": true },
                        required: ["project.incident.auto_rollback"],
                      },
                      {
                        type: "object",
                        properties: { "channel.spawn_on_ask": true },
                        required: ["channel.spawn_on_ask"],
                      },
                      {
                        type: "object",
                        properties: { "project.channel.steer_from_roles": true },
                        required: ["project.channel.steer_from_roles"],
                      },
                      {
                        type: "object",
                        properties: { "user.attach.default_mode": true },
                        required: ["user.attach.default_mode"],
                      },
                      {
                        type: "object",
                        properties: { "project.attach.interactive_allowed": true },
                        required: ["project.attach.interactive_allowed"],
                      },
                      {
                        type: "object",
                        properties: { "temporal.namespace_mode": true },
                        required: ["temporal.namespace_mode"],
                      },
                      {
                        type: "object",
                        properties: { "observability.capture_content": true },
                        required: ["observability.capture_content"],
                      },
                      {
                        type: "object",
                        properties: { "decide.thresholds.{kind}": true },
                        required: ["decide.thresholds.{kind}"],
                      },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.claude": true },
                        required: ["auth.allow_token_in_sandbox.claude"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.codex": true },
                        required: ["auth.allow_token_in_sandbox.codex"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.agy": true },
                        required: ["auth.allow_token_in_sandbox.agy"],
                      },
                      {
                        type: "object",
                        properties: { "decide.hosted.enabled": true },
                        required: ["decide.hosted.enabled"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "observability.capture_content": true },
                        required: ["observability.capture_content"],
                      },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.claude": true },
                        required: ["auth.allow_token_in_sandbox.claude"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.codex": true },
                        required: ["auth.allow_token_in_sandbox.codex"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.agy": true },
                        required: ["auth.allow_token_in_sandbox.agy"],
                      },
                      {
                        type: "object",
                        properties: { "decide.hosted.enabled": true },
                        required: ["decide.hosted.enabled"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { privilegedGrantRef: true }, required: ["privilegedGrantRef"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "user" },
        scopeId: { const: "_instance" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForUser:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "project.skills.source": true },
                        required: ["project.skills.source"],
                      },
                      {
                        type: "object",
                        properties: { "pack.work_type.{id}.migrate_in_flight": true },
                        required: ["pack.work_type.{id}.migrate_in_flight"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.canary_scope": true },
                        required: ["user.release.canary_scope"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.promote_after": true },
                        required: ["user.release.promote_after"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.auto_rollback": true },
                        required: ["user.release.auto_rollback"],
                      },
                      {
                        type: "object",
                        properties: { "intake.self_improvement.enabled": true },
                        required: ["intake.self_improvement.enabled"],
                      },
                      {
                        type: "object",
                        properties: { "project.intake.untrusted_comments": true },
                        required: ["project.intake.untrusted_comments"],
                      },
                      {
                        type: "object",
                        properties: { "project.release.on_partial": true },
                        required: ["project.release.on_partial"],
                      },
                      {
                        type: "object",
                        properties: { "project.incident.auto_rollback": true },
                        required: ["project.incident.auto_rollback"],
                      },
                      {
                        type: "object",
                        properties: { "channel.spawn_on_ask": true },
                        required: ["channel.spawn_on_ask"],
                      },
                      {
                        type: "object",
                        properties: { "project.channel.steer_from_roles": true },
                        required: ["project.channel.steer_from_roles"],
                      },
                      {
                        type: "object",
                        properties: { "user.attach.default_mode": true },
                        required: ["user.attach.default_mode"],
                      },
                      {
                        type: "object",
                        properties: { "project.attach.interactive_allowed": true },
                        required: ["project.attach.interactive_allowed"],
                      },
                      { type: "object", properties: { "session.tools": true }, required: ["session.tools"] },
                      { type: "object", properties: { "policy.preset": true }, required: ["policy.preset"] },
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                      {
                        type: "object",
                        properties: { "policy.protected_paths": true },
                        required: ["policy.protected_paths"],
                      },
                      {
                        type: "object",
                        properties: { "policy.approval.action_ttl": true },
                        required: ["policy.approval.action_ttl"],
                      },
                      {
                        type: "object",
                        properties: { "policy.cache_max_age": true },
                        required: ["policy.cache_max_age"],
                      },
                      {
                        type: "object",
                        properties: { "policy.approval.t2_quorum_allowed": true },
                        required: ["policy.approval.t2_quorum_allowed"],
                      },
                      { type: "object", properties: { "approvals.approver": true }, required: ["approvals.approver"] },
                      {
                        type: "object",
                        properties: { "approvals.structured_facts_model": true },
                        required: ["approvals.structured_facts_model"],
                      },
                      {
                        type: "object",
                        properties: { "project.ship_gate.policy": true },
                        required: ["project.ship_gate.policy"],
                      },
                      { type: "object", properties: { "project.boundary": true }, required: ["project.boundary"] },
                      {
                        type: "object",
                        properties: { "project.trust.sources": true },
                        required: ["project.trust.sources"],
                      },
                      {
                        type: "object",
                        properties: { "taint.pinned_dependencies": true },
                        required: ["taint.pinned_dependencies"],
                      },
                      { type: "object", properties: { "ci.tainted_mode": true }, required: ["ci.tainted_mode"] },
                      { type: "object", properties: { "project.ci.runners": true }, required: ["project.ci.runners"] },
                      {
                        type: "object",
                        properties: { "research.sensitive_web": true },
                        required: ["research.sensitive_web"],
                      },
                      {
                        type: "object",
                        properties: { "research.release.max_bytes": true },
                        required: ["research.release.max_bytes"],
                      },
                      {
                        type: "object",
                        properties: { "research.trusted_origins": true },
                        required: ["research.trusted_origins"],
                      },
                      {
                        type: "object",
                        properties: { "policy.research.mode": true },
                        required: ["policy.research.mode"],
                      },
                      { type: "object", properties: { "secrets.on_detect": true }, required: ["secrets.on_detect"] },
                      {
                        type: "object",
                        properties: { "project.knowledge.shared_scopes": true },
                        required: ["project.knowledge.shared_scopes"],
                      },
                      {
                        type: "object",
                        properties: { "decide.thresholds.{kind}": true },
                        required: ["decide.thresholds.{kind}"],
                      },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.claude": true },
                        required: ["auth.allow_token_in_sandbox.claude"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.codex": true },
                        required: ["auth.allow_token_in_sandbox.codex"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.agy": true },
                        required: ["auth.allow_token_in_sandbox.agy"],
                      },
                      {
                        type: "object",
                        properties: { "decide.hosted.enabled": true },
                        required: ["decide.hosted.enabled"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "policy.approval.t2_quorum_allowed": true },
                        required: ["policy.approval.t2_quorum_allowed"],
                      },
                      {
                        type: "object",
                        properties: { "approvals.structured_facts_model": true },
                        required: ["approvals.structured_facts_model"],
                      },
                      {
                        type: "object",
                        properties: { "project.ship_gate.policy": true },
                        required: ["project.ship_gate.policy"],
                      },
                      { type: "object", properties: { "secrets.on_detect": true }, required: ["secrets.on_detect"] },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.claude": true },
                        required: ["auth.allow_token_in_sandbox.claude"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.codex": true },
                        required: ["auth.allow_token_in_sandbox.codex"],
                      },
                      {
                        type: "object",
                        properties: { "auth.allow_token_in_sandbox.agy": true },
                        required: ["auth.allow_token_in_sandbox.agy"],
                      },
                      {
                        type: "object",
                        properties: { "decide.hosted.enabled": true },
                        required: ["decide.hosted.enabled"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { privilegedGrantRef: true }, required: ["privilegedGrantRef"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "project" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForProject:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "project.skills.source": true },
                        required: ["project.skills.source"],
                      },
                      {
                        type: "object",
                        properties: { "pack.work_type.{id}.migrate_in_flight": true },
                        required: ["pack.work_type.{id}.migrate_in_flight"],
                      },
                      {
                        type: "object",
                        properties: { "user.release.canary_scope": true },
                        required: ["user.release.canary_scope"],
                      },
                      {
                        type: "object",
                        properties: { "project.intake.untrusted_comments": true },
                        required: ["project.intake.untrusted_comments"],
                      },
                      {
                        type: "object",
                        properties: { "project.release.on_partial": true },
                        required: ["project.release.on_partial"],
                      },
                      {
                        type: "object",
                        properties: { "project.incident.auto_rollback": true },
                        required: ["project.incident.auto_rollback"],
                      },
                      {
                        type: "object",
                        properties: { "channel.spawn_on_ask": true },
                        required: ["channel.spawn_on_ask"],
                      },
                      {
                        type: "object",
                        properties: { "project.channel.steer_from_roles": true },
                        required: ["project.channel.steer_from_roles"],
                      },
                      {
                        type: "object",
                        properties: { "project.attach.interactive_allowed": true },
                        required: ["project.attach.interactive_allowed"],
                      },
                      { type: "object", properties: { "session.tools": true }, required: ["session.tools"] },
                      { type: "object", properties: { "policy.preset": true }, required: ["policy.preset"] },
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                      {
                        type: "object",
                        properties: { "policy.protected_paths": true },
                        required: ["policy.protected_paths"],
                      },
                      {
                        type: "object",
                        properties: { "policy.approval.action_ttl": true },
                        required: ["policy.approval.action_ttl"],
                      },
                      {
                        type: "object",
                        properties: { "policy.approval.t2_quorum_allowed": true },
                        required: ["policy.approval.t2_quorum_allowed"],
                      },
                      { type: "object", properties: { "approvals.approver": true }, required: ["approvals.approver"] },
                      {
                        type: "object",
                        properties: { "project.ship_gate.policy": true },
                        required: ["project.ship_gate.policy"],
                      },
                      { type: "object", properties: { "project.boundary": true }, required: ["project.boundary"] },
                      {
                        type: "object",
                        properties: { "project.trust.sources": true },
                        required: ["project.trust.sources"],
                      },
                      {
                        type: "object",
                        properties: { "taint.pinned_dependencies": true },
                        required: ["taint.pinned_dependencies"],
                      },
                      { type: "object", properties: { "ci.tainted_mode": true }, required: ["ci.tainted_mode"] },
                      { type: "object", properties: { "project.ci.runners": true }, required: ["project.ci.runners"] },
                      {
                        type: "object",
                        properties: { "research.sensitive_web": true },
                        required: ["research.sensitive_web"],
                      },
                      {
                        type: "object",
                        properties: { "research.release.max_bytes": true },
                        required: ["research.release.max_bytes"],
                      },
                      {
                        type: "object",
                        properties: { "research.trusted_origins": true },
                        required: ["research.trusted_origins"],
                      },
                      {
                        type: "object",
                        properties: { "policy.research.mode": true },
                        required: ["policy.research.mode"],
                      },
                      { type: "object", properties: { "secrets.on_detect": true }, required: ["secrets.on_detect"] },
                      {
                        type: "object",
                        properties: { "project.knowledge.shared_scopes": true },
                        required: ["project.knowledge.shared_scopes"],
                      },
                      {
                        type: "object",
                        properties: { "decide.thresholds.{kind}": true },
                        required: ["decide.thresholds.{kind}"],
                      },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "policy.widen.{ruleId}": true },
                        required: ["policy.widen.{ruleId}"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      {
                        type: "object",
                        properties: { "policy.approval.t2_quorum_allowed": true },
                        required: ["policy.approval.t2_quorum_allowed"],
                      },
                      {
                        type: "object",
                        properties: { "project.ship_gate.policy": true },
                        required: ["project.ship_gate.policy"],
                      },
                      { type: "object", properties: { "secrets.on_detect": true }, required: ["secrets.on_detect"] },
                      {
                        type: "object",
                        properties: { "decide.ship_gate.quorum_voters": true },
                        required: ["decide.ship_gate.quorum_voters"],
                      },
                      {
                        type: "object",
                        properties: { "policy.widen.{ruleId}": true },
                        required: ["policy.widen.{ruleId}"],
                      },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { privilegedGrantRef: true }, required: ["privilegedGrantRef"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "work_type" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForWorkType:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      { type: "object", properties: { "session.tools": true }, required: ["session.tools"] },
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "role" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForRole:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      { type: "object", properties: { "session.tools": true }, required: ["session.tools"] },
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "stage" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForStage:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      { type: "object", properties: { "session.tools": true }, required: ["session.tools"] },
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
      ],
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
      properties: {
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        layer: { const: "session" },
        scopeId: { $ref: "urn:factory:common:Id:1" },
        expectedRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        patch: { $ref: "urn:factory:settings:SettingsPatchForSession:1" },
        privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
        stepUpProof: { $ref: "urn:factory:common:Id:1" },
      },
      allOf: [
        {
          anyOf: [
            {
              not: {
                type: "object",
                required: ["patch"],
                properties: {
                  patch: {
                    type: "object",
                    anyOf: [
                      { type: "object", properties: { "policy.hard_deny": true }, required: ["policy.hard_deny"] },
                    ],
                  },
                },
              },
            },
            { type: "object", properties: { stepUpProof: true }, required: ["stepUpProof"] },
          ],
        },
      ],
    },
  ],
  discriminator: { propertyName: "layer" },
};
const schema106 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsWriteCommand:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate39.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.layer;
    if (typeof tag0 == "string") {
      if (tag0 === "machine") {
        const _errs5 = errors;
        let valid3 = false;
        const _errs6 = errors;
        const _errs7 = errors;
        const _errs8 = errors;
        if (errors === _errs8) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing0;
            if (data.patch === undefined && (missing0 = "patch")) {
              const err0 = {};
              if (vErrors === null) {
                vErrors = [err0];
              } else {
                vErrors.push(err0);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data0 = data.patch;
                if (!(data0 && typeof data0 == "object" && !Array.isArray(data0))) {
                  const err1 = {};
                  if (vErrors === null) {
                    vErrors = [err1];
                  } else {
                    vErrors.push(err1);
                  }
                  errors++;
                }
                const _errs12 = errors;
                let valid6 = false;
                const _errs13 = errors;
                if (errors === _errs13) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing1;
                    if (data0["project.skills.source"] === undefined && (missing1 = "project.skills.source")) {
                      const err2 = {};
                      if (vErrors === null) {
                        vErrors = [err2];
                      } else {
                        vErrors.push(err2);
                      }
                      errors++;
                    }
                  } else {
                    const err3 = {};
                    if (vErrors === null) {
                      vErrors = [err3];
                    } else {
                      vErrors.push(err3);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs13 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  var props0 = {};
                  props0["project.skills.source"] = true;
                }
                const _errs15 = errors;
                if (errors === _errs15) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing2;
                    if (
                      data0["pack.work_type.{id}.migrate_in_flight"] === undefined &&
                      (missing2 = "pack.work_type.{id}.migrate_in_flight")
                    ) {
                      const err4 = {};
                      if (vErrors === null) {
                        vErrors = [err4];
                      } else {
                        vErrors.push(err4);
                      }
                      errors++;
                    }
                  } else {
                    const err5 = {};
                    if (vErrors === null) {
                      vErrors = [err5];
                    } else {
                      vErrors.push(err5);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs15 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["pack.work_type.{id}.migrate_in_flight"] = true;
                  }
                }
                const _errs17 = errors;
                if (errors === _errs17) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing3;
                    if (data0["user.release.canary_scope"] === undefined && (missing3 = "user.release.canary_scope")) {
                      const err6 = {};
                      if (vErrors === null) {
                        vErrors = [err6];
                      } else {
                        vErrors.push(err6);
                      }
                      errors++;
                    }
                  } else {
                    const err7 = {};
                    if (vErrors === null) {
                      vErrors = [err7];
                    } else {
                      vErrors.push(err7);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs17 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["user.release.canary_scope"] = true;
                  }
                }
                const _errs19 = errors;
                if (errors === _errs19) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing4;
                    if (
                      data0["user.release.promote_after"] === undefined &&
                      (missing4 = "user.release.promote_after")
                    ) {
                      const err8 = {};
                      if (vErrors === null) {
                        vErrors = [err8];
                      } else {
                        vErrors.push(err8);
                      }
                      errors++;
                    }
                  } else {
                    const err9 = {};
                    if (vErrors === null) {
                      vErrors = [err9];
                    } else {
                      vErrors.push(err9);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs19 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["user.release.promote_after"] = true;
                  }
                }
                const _errs21 = errors;
                if (errors === _errs21) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing5;
                    if (
                      data0["user.release.auto_rollback"] === undefined &&
                      (missing5 = "user.release.auto_rollback")
                    ) {
                      const err10 = {};
                      if (vErrors === null) {
                        vErrors = [err10];
                      } else {
                        vErrors.push(err10);
                      }
                      errors++;
                    }
                  } else {
                    const err11 = {};
                    if (vErrors === null) {
                      vErrors = [err11];
                    } else {
                      vErrors.push(err11);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs21 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["user.release.auto_rollback"] = true;
                  }
                }
                const _errs23 = errors;
                if (errors === _errs23) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing6;
                    if (
                      data0["intake.self_improvement.enabled"] === undefined &&
                      (missing6 = "intake.self_improvement.enabled")
                    ) {
                      const err12 = {};
                      if (vErrors === null) {
                        vErrors = [err12];
                      } else {
                        vErrors.push(err12);
                      }
                      errors++;
                    }
                  } else {
                    const err13 = {};
                    if (vErrors === null) {
                      vErrors = [err13];
                    } else {
                      vErrors.push(err13);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs23 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["intake.self_improvement.enabled"] = true;
                  }
                }
                const _errs25 = errors;
                if (errors === _errs25) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing7;
                    if (
                      data0["project.intake.untrusted_comments"] === undefined &&
                      (missing7 = "project.intake.untrusted_comments")
                    ) {
                      const err14 = {};
                      if (vErrors === null) {
                        vErrors = [err14];
                      } else {
                        vErrors.push(err14);
                      }
                      errors++;
                    }
                  } else {
                    const err15 = {};
                    if (vErrors === null) {
                      vErrors = [err15];
                    } else {
                      vErrors.push(err15);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs25 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["project.intake.untrusted_comments"] = true;
                  }
                }
                const _errs27 = errors;
                if (errors === _errs27) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing8;
                    if (
                      data0["project.release.on_partial"] === undefined &&
                      (missing8 = "project.release.on_partial")
                    ) {
                      const err16 = {};
                      if (vErrors === null) {
                        vErrors = [err16];
                      } else {
                        vErrors.push(err16);
                      }
                      errors++;
                    }
                  } else {
                    const err17 = {};
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs27 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["project.release.on_partial"] = true;
                  }
                }
                const _errs29 = errors;
                if (errors === _errs29) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing9;
                    if (
                      data0["project.incident.auto_rollback"] === undefined &&
                      (missing9 = "project.incident.auto_rollback")
                    ) {
                      const err18 = {};
                      if (vErrors === null) {
                        vErrors = [err18];
                      } else {
                        vErrors.push(err18);
                      }
                      errors++;
                    }
                  } else {
                    const err19 = {};
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs29 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["project.incident.auto_rollback"] = true;
                  }
                }
                const _errs31 = errors;
                if (errors === _errs31) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing10;
                    if (data0["channel.spawn_on_ask"] === undefined && (missing10 = "channel.spawn_on_ask")) {
                      const err20 = {};
                      if (vErrors === null) {
                        vErrors = [err20];
                      } else {
                        vErrors.push(err20);
                      }
                      errors++;
                    }
                  } else {
                    const err21 = {};
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs31 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["channel.spawn_on_ask"] = true;
                  }
                }
                const _errs33 = errors;
                if (errors === _errs33) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing11;
                    if (
                      data0["project.channel.steer_from_roles"] === undefined &&
                      (missing11 = "project.channel.steer_from_roles")
                    ) {
                      const err22 = {};
                      if (vErrors === null) {
                        vErrors = [err22];
                      } else {
                        vErrors.push(err22);
                      }
                      errors++;
                    }
                  } else {
                    const err23 = {};
                    if (vErrors === null) {
                      vErrors = [err23];
                    } else {
                      vErrors.push(err23);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs33 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["project.channel.steer_from_roles"] = true;
                  }
                }
                const _errs35 = errors;
                if (errors === _errs35) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing12;
                    if (data0["user.attach.default_mode"] === undefined && (missing12 = "user.attach.default_mode")) {
                      const err24 = {};
                      if (vErrors === null) {
                        vErrors = [err24];
                      } else {
                        vErrors.push(err24);
                      }
                      errors++;
                    }
                  } else {
                    const err25 = {};
                    if (vErrors === null) {
                      vErrors = [err25];
                    } else {
                      vErrors.push(err25);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs35 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["user.attach.default_mode"] = true;
                  }
                }
                const _errs37 = errors;
                if (errors === _errs37) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing13;
                    if (
                      data0["project.attach.interactive_allowed"] === undefined &&
                      (missing13 = "project.attach.interactive_allowed")
                    ) {
                      const err26 = {};
                      if (vErrors === null) {
                        vErrors = [err26];
                      } else {
                        vErrors.push(err26);
                      }
                      errors++;
                    }
                  } else {
                    const err27 = {};
                    if (vErrors === null) {
                      vErrors = [err27];
                    } else {
                      vErrors.push(err27);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs37 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["project.attach.interactive_allowed"] = true;
                  }
                }
                const _errs39 = errors;
                if (errors === _errs39) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing14;
                    if (data0["temporal.namespace_mode"] === undefined && (missing14 = "temporal.namespace_mode")) {
                      const err28 = {};
                      if (vErrors === null) {
                        vErrors = [err28];
                      } else {
                        vErrors.push(err28);
                      }
                      errors++;
                    }
                  } else {
                    const err29 = {};
                    if (vErrors === null) {
                      vErrors = [err29];
                    } else {
                      vErrors.push(err29);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs39 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["temporal.namespace_mode"] = true;
                  }
                }
                const _errs41 = errors;
                if (errors === _errs41) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing15;
                    if (
                      data0["observability.capture_content"] === undefined &&
                      (missing15 = "observability.capture_content")
                    ) {
                      const err30 = {};
                      if (vErrors === null) {
                        vErrors = [err30];
                      } else {
                        vErrors.push(err30);
                      }
                      errors++;
                    }
                  } else {
                    const err31 = {};
                    if (vErrors === null) {
                      vErrors = [err31];
                    } else {
                      vErrors.push(err31);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs41 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["observability.capture_content"] = true;
                  }
                }
                const _errs43 = errors;
                if (errors === _errs43) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing16;
                    if (data0["decide.thresholds.{kind}"] === undefined && (missing16 = "decide.thresholds.{kind}")) {
                      const err32 = {};
                      if (vErrors === null) {
                        vErrors = [err32];
                      } else {
                        vErrors.push(err32);
                      }
                      errors++;
                    }
                  } else {
                    const err33 = {};
                    if (vErrors === null) {
                      vErrors = [err33];
                    } else {
                      vErrors.push(err33);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs43 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["decide.thresholds.{kind}"] = true;
                  }
                }
                const _errs45 = errors;
                if (errors === _errs45) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing17;
                    if (
                      data0["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing17 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err34 = {};
                      if (vErrors === null) {
                        vErrors = [err34];
                      } else {
                        vErrors.push(err34);
                      }
                      errors++;
                    }
                  } else {
                    const err35 = {};
                    if (vErrors === null) {
                      vErrors = [err35];
                    } else {
                      vErrors.push(err35);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs45 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs47 = errors;
                if (errors === _errs47) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing18;
                    if (
                      data0["auth.allow_token_in_sandbox.claude"] === undefined &&
                      (missing18 = "auth.allow_token_in_sandbox.claude")
                    ) {
                      const err36 = {};
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                  } else {
                    const err37 = {};
                    if (vErrors === null) {
                      vErrors = [err37];
                    } else {
                      vErrors.push(err37);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs47 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["auth.allow_token_in_sandbox.claude"] = true;
                  }
                }
                const _errs49 = errors;
                if (errors === _errs49) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing19;
                    if (
                      data0["auth.allow_token_in_sandbox.codex"] === undefined &&
                      (missing19 = "auth.allow_token_in_sandbox.codex")
                    ) {
                      const err38 = {};
                      if (vErrors === null) {
                        vErrors = [err38];
                      } else {
                        vErrors.push(err38);
                      }
                      errors++;
                    }
                  } else {
                    const err39 = {};
                    if (vErrors === null) {
                      vErrors = [err39];
                    } else {
                      vErrors.push(err39);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs49 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["auth.allow_token_in_sandbox.codex"] = true;
                  }
                }
                const _errs51 = errors;
                if (errors === _errs51) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing20;
                    if (
                      data0["auth.allow_token_in_sandbox.agy"] === undefined &&
                      (missing20 = "auth.allow_token_in_sandbox.agy")
                    ) {
                      const err40 = {};
                      if (vErrors === null) {
                        vErrors = [err40];
                      } else {
                        vErrors.push(err40);
                      }
                      errors++;
                    }
                  } else {
                    const err41 = {};
                    if (vErrors === null) {
                      vErrors = [err41];
                    } else {
                      vErrors.push(err41);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs51 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["auth.allow_token_in_sandbox.agy"] = true;
                  }
                }
                const _errs53 = errors;
                if (errors === _errs53) {
                  if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
                    let missing21;
                    if (data0["decide.hosted.enabled"] === undefined && (missing21 = "decide.hosted.enabled")) {
                      const err42 = {};
                      if (vErrors === null) {
                        vErrors = [err42];
                      } else {
                        vErrors.push(err42);
                      }
                      errors++;
                    }
                  } else {
                    const err43 = {};
                    if (vErrors === null) {
                      vErrors = [err43];
                    } else {
                      vErrors.push(err43);
                    }
                    errors++;
                  }
                }
                var _valid1 = _errs53 === errors;
                valid6 = valid6 || _valid1;
                if (_valid1) {
                  if (props0 !== true) {
                    props0 = props0 || {};
                    props0["decide.hosted.enabled"] = true;
                  }
                }
                if (!valid6) {
                  const err44 = {};
                  if (vErrors === null) {
                    vErrors = [err44];
                  } else {
                    vErrors.push(err44);
                  }
                  errors++;
                } else {
                  errors = _errs12;
                  if (vErrors !== null) {
                    if (_errs12) {
                      vErrors.length = _errs12;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err45 = {};
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
        }
        var valid4 = _errs8 === errors;
        if (valid4) {
          const err46 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err46];
          } else {
            vErrors.push(err46);
          }
          errors++;
        } else {
          errors = _errs7;
          if (vErrors !== null) {
            if (_errs7) {
              vErrors.length = _errs7;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid0 = _errs6 === errors;
        valid3 = valid3 || _valid0;
        const _errs55 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err47 = {
              instancePath,
              schemaPath: "#/oneOf/0/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err47];
            } else {
              vErrors.push(err47);
            }
            errors++;
          }
        } else {
          const err48 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err48];
          } else {
            vErrors.push(err48);
          }
          errors++;
        }
        var _valid0 = _errs55 === errors;
        valid3 = valid3 || _valid0;
        if (_valid0) {
          var props1 = {};
          props1.stepUpProof = true;
        }
        if (!valid3) {
          const err49 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err49];
          } else {
            vErrors.push(err49);
          }
          errors++;
        } else {
          errors = _errs5;
          if (vErrors !== null) {
            if (_errs5) {
              vErrors.length = _errs5;
            } else {
              vErrors = null;
            }
          }
        }
        const _errs58 = errors;
        let valid7 = false;
        const _errs59 = errors;
        const _errs60 = errors;
        const _errs61 = errors;
        if (errors === _errs61) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing22;
            if (data.patch === undefined && (missing22 = "patch")) {
              const err50 = {};
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data1 = data.patch;
                if (!(data1 && typeof data1 == "object" && !Array.isArray(data1))) {
                  const err51 = {};
                  if (vErrors === null) {
                    vErrors = [err51];
                  } else {
                    vErrors.push(err51);
                  }
                  errors++;
                }
                const _errs65 = errors;
                let valid10 = false;
                const _errs66 = errors;
                if (errors === _errs66) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing23;
                    if (
                      data1["observability.capture_content"] === undefined &&
                      (missing23 = "observability.capture_content")
                    ) {
                      const err52 = {};
                      if (vErrors === null) {
                        vErrors = [err52];
                      } else {
                        vErrors.push(err52);
                      }
                      errors++;
                    }
                  } else {
                    const err53 = {};
                    if (vErrors === null) {
                      vErrors = [err53];
                    } else {
                      vErrors.push(err53);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs66 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  var props2 = {};
                  props2["observability.capture_content"] = true;
                }
                const _errs68 = errors;
                if (errors === _errs68) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing24;
                    if (
                      data1["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing24 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err54 = {};
                      if (vErrors === null) {
                        vErrors = [err54];
                      } else {
                        vErrors.push(err54);
                      }
                      errors++;
                    }
                  } else {
                    const err55 = {};
                    if (vErrors === null) {
                      vErrors = [err55];
                    } else {
                      vErrors.push(err55);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs68 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  if (props2 !== true) {
                    props2 = props2 || {};
                    props2["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs70 = errors;
                if (errors === _errs70) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing25;
                    if (
                      data1["auth.allow_token_in_sandbox.claude"] === undefined &&
                      (missing25 = "auth.allow_token_in_sandbox.claude")
                    ) {
                      const err56 = {};
                      if (vErrors === null) {
                        vErrors = [err56];
                      } else {
                        vErrors.push(err56);
                      }
                      errors++;
                    }
                  } else {
                    const err57 = {};
                    if (vErrors === null) {
                      vErrors = [err57];
                    } else {
                      vErrors.push(err57);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs70 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  if (props2 !== true) {
                    props2 = props2 || {};
                    props2["auth.allow_token_in_sandbox.claude"] = true;
                  }
                }
                const _errs72 = errors;
                if (errors === _errs72) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing26;
                    if (
                      data1["auth.allow_token_in_sandbox.codex"] === undefined &&
                      (missing26 = "auth.allow_token_in_sandbox.codex")
                    ) {
                      const err58 = {};
                      if (vErrors === null) {
                        vErrors = [err58];
                      } else {
                        vErrors.push(err58);
                      }
                      errors++;
                    }
                  } else {
                    const err59 = {};
                    if (vErrors === null) {
                      vErrors = [err59];
                    } else {
                      vErrors.push(err59);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs72 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  if (props2 !== true) {
                    props2 = props2 || {};
                    props2["auth.allow_token_in_sandbox.codex"] = true;
                  }
                }
                const _errs74 = errors;
                if (errors === _errs74) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing27;
                    if (
                      data1["auth.allow_token_in_sandbox.agy"] === undefined &&
                      (missing27 = "auth.allow_token_in_sandbox.agy")
                    ) {
                      const err60 = {};
                      if (vErrors === null) {
                        vErrors = [err60];
                      } else {
                        vErrors.push(err60);
                      }
                      errors++;
                    }
                  } else {
                    const err61 = {};
                    if (vErrors === null) {
                      vErrors = [err61];
                    } else {
                      vErrors.push(err61);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs74 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  if (props2 !== true) {
                    props2 = props2 || {};
                    props2["auth.allow_token_in_sandbox.agy"] = true;
                  }
                }
                const _errs76 = errors;
                if (errors === _errs76) {
                  if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                    let missing28;
                    if (data1["decide.hosted.enabled"] === undefined && (missing28 = "decide.hosted.enabled")) {
                      const err62 = {};
                      if (vErrors === null) {
                        vErrors = [err62];
                      } else {
                        vErrors.push(err62);
                      }
                      errors++;
                    }
                  } else {
                    const err63 = {};
                    if (vErrors === null) {
                      vErrors = [err63];
                    } else {
                      vErrors.push(err63);
                    }
                    errors++;
                  }
                }
                var _valid3 = _errs76 === errors;
                valid10 = valid10 || _valid3;
                if (_valid3) {
                  if (props2 !== true) {
                    props2 = props2 || {};
                    props2["decide.hosted.enabled"] = true;
                  }
                }
                if (!valid10) {
                  const err64 = {};
                  if (vErrors === null) {
                    vErrors = [err64];
                  } else {
                    vErrors.push(err64);
                  }
                  errors++;
                } else {
                  errors = _errs65;
                  if (vErrors !== null) {
                    if (_errs65) {
                      vErrors.length = _errs65;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err65 = {};
            if (vErrors === null) {
              vErrors = [err65];
            } else {
              vErrors.push(err65);
            }
            errors++;
          }
        }
        var valid8 = _errs61 === errors;
        if (valid8) {
          const err66 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/1/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err66];
          } else {
            vErrors.push(err66);
          }
          errors++;
        } else {
          errors = _errs60;
          if (vErrors !== null) {
            if (_errs60) {
              vErrors.length = _errs60;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid2 = _errs59 === errors;
        valid7 = valid7 || _valid2;
        const _errs78 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.privilegedGrantRef === undefined) {
            const err67 = {
              instancePath,
              schemaPath: "#/oneOf/0/allOf/1/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "privilegedGrantRef" },
              message: "must have required property '" + "privilegedGrantRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err67];
            } else {
              vErrors.push(err67);
            }
            errors++;
          }
        } else {
          const err68 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/1/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err68];
          } else {
            vErrors.push(err68);
          }
          errors++;
        }
        var _valid2 = _errs78 === errors;
        valid7 = valid7 || _valid2;
        if (_valid2) {
          var props3 = {};
          props3.privilegedGrantRef = true;
        }
        if (!valid7) {
          const err69 = {
            instancePath,
            schemaPath: "#/oneOf/0/allOf/1/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err69];
          } else {
            vErrors.push(err69);
          }
          errors++;
        } else {
          errors = _errs58;
          if (vErrors !== null) {
            if (_errs58) {
              vErrors.length = _errs58;
            } else {
              vErrors = null;
            }
          }
        }
        if (props1 !== true && props3 !== undefined) {
          if (props3 === true) {
            props1 = true;
          } else {
            props1 = props1 || {};
            Object.assign(props1, props3);
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err70 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err70];
            } else {
              vErrors.push(err70);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err71 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err71];
            } else {
              vErrors.push(err71);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err72 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err72];
            } else {
              vErrors.push(err72);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err73 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err73];
            } else {
              vErrors.push(err73);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err74 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err74];
            } else {
              vErrors.push(err74);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "commandId" ||
                key0 === "layer" ||
                key0 === "scopeId" ||
                key0 === "expectedRevision" ||
                key0 === "patch" ||
                key0 === "privilegedGrantRef" ||
                key0 === "stepUpProof"
              )
            ) {
              const err75 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err75];
              } else {
                vErrors.push(err75);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data2 = data.commandId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err76 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err76];
                } else {
                  vErrors.push(err76);
                }
                errors++;
              }
            } else {
              const err77 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err77];
              } else {
                vErrors.push(err77);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("machine" !== data.layer) {
              const err78 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/0/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "machine" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err78];
              } else {
                vErrors.push(err78);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data4 = data.scopeId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err79 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err79];
                } else {
                  vErrors.push(err79);
                }
                errors++;
              }
            } else {
              const err80 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err80];
              } else {
                vErrors.push(err80);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data5 = data.expectedRevision;
            if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
              const err81 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/0/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err81];
              } else {
                vErrors.push(err81);
              }
              errors++;
            }
            if (typeof data5 == "number" && isFinite(data5)) {
              if (data5 > 9007199254740991 || isNaN(data5)) {
                const err82 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/0/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err82];
                } else {
                  vErrors.push(err82);
                }
                errors++;
              }
              if (data5 < 0 || isNaN(data5)) {
                const err83 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/0/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err83];
                } else {
                  vErrors.push(err83);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate25(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data7 = data.privilegedGrantRef;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err84 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err84];
                } else {
                  vErrors.push(err84);
                }
                errors++;
              }
            } else {
              const err85 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err85];
              } else {
                vErrors.push(err85);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data8 = data.stepUpProof;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err86 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err86];
                } else {
                  vErrors.push(err86);
                }
                errors++;
              }
            } else {
              const err87 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err87];
              } else {
                vErrors.push(err87);
              }
              errors++;
            }
          }
        } else {
          const err88 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err88];
          } else {
            vErrors.push(err88);
          }
          errors++;
        }
        var props4 = true;
      } else if (tag0 === "user") {
        const _errs100 = errors;
        let valid18 = false;
        const _errs101 = errors;
        const _errs102 = errors;
        const _errs103 = errors;
        if (errors === _errs103) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing29;
            if (data.patch === undefined && (missing29 = "patch")) {
              const err89 = {};
              if (vErrors === null) {
                vErrors = [err89];
              } else {
                vErrors.push(err89);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data9 = data.patch;
                if (!(data9 && typeof data9 == "object" && !Array.isArray(data9))) {
                  const err90 = {};
                  if (vErrors === null) {
                    vErrors = [err90];
                  } else {
                    vErrors.push(err90);
                  }
                  errors++;
                }
                const _errs107 = errors;
                let valid21 = false;
                const _errs108 = errors;
                if (errors === _errs108) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing30;
                    if (data9["project.skills.source"] === undefined && (missing30 = "project.skills.source")) {
                      const err91 = {};
                      if (vErrors === null) {
                        vErrors = [err91];
                      } else {
                        vErrors.push(err91);
                      }
                      errors++;
                    }
                  } else {
                    const err92 = {};
                    if (vErrors === null) {
                      vErrors = [err92];
                    } else {
                      vErrors.push(err92);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs108 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  var props5 = {};
                  props5["project.skills.source"] = true;
                }
                const _errs110 = errors;
                if (errors === _errs110) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing31;
                    if (
                      data9["pack.work_type.{id}.migrate_in_flight"] === undefined &&
                      (missing31 = "pack.work_type.{id}.migrate_in_flight")
                    ) {
                      const err93 = {};
                      if (vErrors === null) {
                        vErrors = [err93];
                      } else {
                        vErrors.push(err93);
                      }
                      errors++;
                    }
                  } else {
                    const err94 = {};
                    if (vErrors === null) {
                      vErrors = [err94];
                    } else {
                      vErrors.push(err94);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs110 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["pack.work_type.{id}.migrate_in_flight"] = true;
                  }
                }
                const _errs112 = errors;
                if (errors === _errs112) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing32;
                    if (data9["user.release.canary_scope"] === undefined && (missing32 = "user.release.canary_scope")) {
                      const err95 = {};
                      if (vErrors === null) {
                        vErrors = [err95];
                      } else {
                        vErrors.push(err95);
                      }
                      errors++;
                    }
                  } else {
                    const err96 = {};
                    if (vErrors === null) {
                      vErrors = [err96];
                    } else {
                      vErrors.push(err96);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs112 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["user.release.canary_scope"] = true;
                  }
                }
                const _errs114 = errors;
                if (errors === _errs114) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing33;
                    if (
                      data9["user.release.promote_after"] === undefined &&
                      (missing33 = "user.release.promote_after")
                    ) {
                      const err97 = {};
                      if (vErrors === null) {
                        vErrors = [err97];
                      } else {
                        vErrors.push(err97);
                      }
                      errors++;
                    }
                  } else {
                    const err98 = {};
                    if (vErrors === null) {
                      vErrors = [err98];
                    } else {
                      vErrors.push(err98);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs114 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["user.release.promote_after"] = true;
                  }
                }
                const _errs116 = errors;
                if (errors === _errs116) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing34;
                    if (
                      data9["user.release.auto_rollback"] === undefined &&
                      (missing34 = "user.release.auto_rollback")
                    ) {
                      const err99 = {};
                      if (vErrors === null) {
                        vErrors = [err99];
                      } else {
                        vErrors.push(err99);
                      }
                      errors++;
                    }
                  } else {
                    const err100 = {};
                    if (vErrors === null) {
                      vErrors = [err100];
                    } else {
                      vErrors.push(err100);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs116 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["user.release.auto_rollback"] = true;
                  }
                }
                const _errs118 = errors;
                if (errors === _errs118) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing35;
                    if (
                      data9["intake.self_improvement.enabled"] === undefined &&
                      (missing35 = "intake.self_improvement.enabled")
                    ) {
                      const err101 = {};
                      if (vErrors === null) {
                        vErrors = [err101];
                      } else {
                        vErrors.push(err101);
                      }
                      errors++;
                    }
                  } else {
                    const err102 = {};
                    if (vErrors === null) {
                      vErrors = [err102];
                    } else {
                      vErrors.push(err102);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs118 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["intake.self_improvement.enabled"] = true;
                  }
                }
                const _errs120 = errors;
                if (errors === _errs120) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing36;
                    if (
                      data9["project.intake.untrusted_comments"] === undefined &&
                      (missing36 = "project.intake.untrusted_comments")
                    ) {
                      const err103 = {};
                      if (vErrors === null) {
                        vErrors = [err103];
                      } else {
                        vErrors.push(err103);
                      }
                      errors++;
                    }
                  } else {
                    const err104 = {};
                    if (vErrors === null) {
                      vErrors = [err104];
                    } else {
                      vErrors.push(err104);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs120 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.intake.untrusted_comments"] = true;
                  }
                }
                const _errs122 = errors;
                if (errors === _errs122) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing37;
                    if (
                      data9["project.release.on_partial"] === undefined &&
                      (missing37 = "project.release.on_partial")
                    ) {
                      const err105 = {};
                      if (vErrors === null) {
                        vErrors = [err105];
                      } else {
                        vErrors.push(err105);
                      }
                      errors++;
                    }
                  } else {
                    const err106 = {};
                    if (vErrors === null) {
                      vErrors = [err106];
                    } else {
                      vErrors.push(err106);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs122 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.release.on_partial"] = true;
                  }
                }
                const _errs124 = errors;
                if (errors === _errs124) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing38;
                    if (
                      data9["project.incident.auto_rollback"] === undefined &&
                      (missing38 = "project.incident.auto_rollback")
                    ) {
                      const err107 = {};
                      if (vErrors === null) {
                        vErrors = [err107];
                      } else {
                        vErrors.push(err107);
                      }
                      errors++;
                    }
                  } else {
                    const err108 = {};
                    if (vErrors === null) {
                      vErrors = [err108];
                    } else {
                      vErrors.push(err108);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs124 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.incident.auto_rollback"] = true;
                  }
                }
                const _errs126 = errors;
                if (errors === _errs126) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing39;
                    if (data9["channel.spawn_on_ask"] === undefined && (missing39 = "channel.spawn_on_ask")) {
                      const err109 = {};
                      if (vErrors === null) {
                        vErrors = [err109];
                      } else {
                        vErrors.push(err109);
                      }
                      errors++;
                    }
                  } else {
                    const err110 = {};
                    if (vErrors === null) {
                      vErrors = [err110];
                    } else {
                      vErrors.push(err110);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs126 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["channel.spawn_on_ask"] = true;
                  }
                }
                const _errs128 = errors;
                if (errors === _errs128) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing40;
                    if (
                      data9["project.channel.steer_from_roles"] === undefined &&
                      (missing40 = "project.channel.steer_from_roles")
                    ) {
                      const err111 = {};
                      if (vErrors === null) {
                        vErrors = [err111];
                      } else {
                        vErrors.push(err111);
                      }
                      errors++;
                    }
                  } else {
                    const err112 = {};
                    if (vErrors === null) {
                      vErrors = [err112];
                    } else {
                      vErrors.push(err112);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs128 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.channel.steer_from_roles"] = true;
                  }
                }
                const _errs130 = errors;
                if (errors === _errs130) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing41;
                    if (data9["user.attach.default_mode"] === undefined && (missing41 = "user.attach.default_mode")) {
                      const err113 = {};
                      if (vErrors === null) {
                        vErrors = [err113];
                      } else {
                        vErrors.push(err113);
                      }
                      errors++;
                    }
                  } else {
                    const err114 = {};
                    if (vErrors === null) {
                      vErrors = [err114];
                    } else {
                      vErrors.push(err114);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs130 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["user.attach.default_mode"] = true;
                  }
                }
                const _errs132 = errors;
                if (errors === _errs132) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing42;
                    if (
                      data9["project.attach.interactive_allowed"] === undefined &&
                      (missing42 = "project.attach.interactive_allowed")
                    ) {
                      const err115 = {};
                      if (vErrors === null) {
                        vErrors = [err115];
                      } else {
                        vErrors.push(err115);
                      }
                      errors++;
                    }
                  } else {
                    const err116 = {};
                    if (vErrors === null) {
                      vErrors = [err116];
                    } else {
                      vErrors.push(err116);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs132 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.attach.interactive_allowed"] = true;
                  }
                }
                const _errs134 = errors;
                if (errors === _errs134) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing43;
                    if (data9["session.tools"] === undefined && (missing43 = "session.tools")) {
                      const err117 = {};
                      if (vErrors === null) {
                        vErrors = [err117];
                      } else {
                        vErrors.push(err117);
                      }
                      errors++;
                    }
                  } else {
                    const err118 = {};
                    if (vErrors === null) {
                      vErrors = [err118];
                    } else {
                      vErrors.push(err118);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs134 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["session.tools"] = true;
                  }
                }
                const _errs136 = errors;
                if (errors === _errs136) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing44;
                    if (data9["policy.preset"] === undefined && (missing44 = "policy.preset")) {
                      const err119 = {};
                      if (vErrors === null) {
                        vErrors = [err119];
                      } else {
                        vErrors.push(err119);
                      }
                      errors++;
                    }
                  } else {
                    const err120 = {};
                    if (vErrors === null) {
                      vErrors = [err120];
                    } else {
                      vErrors.push(err120);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs136 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.preset"] = true;
                  }
                }
                const _errs138 = errors;
                if (errors === _errs138) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing45;
                    if (data9["policy.hard_deny"] === undefined && (missing45 = "policy.hard_deny")) {
                      const err121 = {};
                      if (vErrors === null) {
                        vErrors = [err121];
                      } else {
                        vErrors.push(err121);
                      }
                      errors++;
                    }
                  } else {
                    const err122 = {};
                    if (vErrors === null) {
                      vErrors = [err122];
                    } else {
                      vErrors.push(err122);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs138 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.hard_deny"] = true;
                  }
                }
                const _errs140 = errors;
                if (errors === _errs140) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing46;
                    if (data9["policy.protected_paths"] === undefined && (missing46 = "policy.protected_paths")) {
                      const err123 = {};
                      if (vErrors === null) {
                        vErrors = [err123];
                      } else {
                        vErrors.push(err123);
                      }
                      errors++;
                    }
                  } else {
                    const err124 = {};
                    if (vErrors === null) {
                      vErrors = [err124];
                    } else {
                      vErrors.push(err124);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs140 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.protected_paths"] = true;
                  }
                }
                const _errs142 = errors;
                if (errors === _errs142) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing47;
                    if (
                      data9["policy.approval.action_ttl"] === undefined &&
                      (missing47 = "policy.approval.action_ttl")
                    ) {
                      const err125 = {};
                      if (vErrors === null) {
                        vErrors = [err125];
                      } else {
                        vErrors.push(err125);
                      }
                      errors++;
                    }
                  } else {
                    const err126 = {};
                    if (vErrors === null) {
                      vErrors = [err126];
                    } else {
                      vErrors.push(err126);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs142 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.approval.action_ttl"] = true;
                  }
                }
                const _errs144 = errors;
                if (errors === _errs144) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing48;
                    if (data9["policy.cache_max_age"] === undefined && (missing48 = "policy.cache_max_age")) {
                      const err127 = {};
                      if (vErrors === null) {
                        vErrors = [err127];
                      } else {
                        vErrors.push(err127);
                      }
                      errors++;
                    }
                  } else {
                    const err128 = {};
                    if (vErrors === null) {
                      vErrors = [err128];
                    } else {
                      vErrors.push(err128);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs144 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.cache_max_age"] = true;
                  }
                }
                const _errs146 = errors;
                if (errors === _errs146) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing49;
                    if (
                      data9["policy.approval.t2_quorum_allowed"] === undefined &&
                      (missing49 = "policy.approval.t2_quorum_allowed")
                    ) {
                      const err129 = {};
                      if (vErrors === null) {
                        vErrors = [err129];
                      } else {
                        vErrors.push(err129);
                      }
                      errors++;
                    }
                  } else {
                    const err130 = {};
                    if (vErrors === null) {
                      vErrors = [err130];
                    } else {
                      vErrors.push(err130);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs146 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.approval.t2_quorum_allowed"] = true;
                  }
                }
                const _errs148 = errors;
                if (errors === _errs148) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing50;
                    if (data9["approvals.approver"] === undefined && (missing50 = "approvals.approver")) {
                      const err131 = {};
                      if (vErrors === null) {
                        vErrors = [err131];
                      } else {
                        vErrors.push(err131);
                      }
                      errors++;
                    }
                  } else {
                    const err132 = {};
                    if (vErrors === null) {
                      vErrors = [err132];
                    } else {
                      vErrors.push(err132);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs148 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["approvals.approver"] = true;
                  }
                }
                const _errs150 = errors;
                if (errors === _errs150) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing51;
                    if (
                      data9["approvals.structured_facts_model"] === undefined &&
                      (missing51 = "approvals.structured_facts_model")
                    ) {
                      const err133 = {};
                      if (vErrors === null) {
                        vErrors = [err133];
                      } else {
                        vErrors.push(err133);
                      }
                      errors++;
                    }
                  } else {
                    const err134 = {};
                    if (vErrors === null) {
                      vErrors = [err134];
                    } else {
                      vErrors.push(err134);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs150 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["approvals.structured_facts_model"] = true;
                  }
                }
                const _errs152 = errors;
                if (errors === _errs152) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing52;
                    if (data9["project.ship_gate.policy"] === undefined && (missing52 = "project.ship_gate.policy")) {
                      const err135 = {};
                      if (vErrors === null) {
                        vErrors = [err135];
                      } else {
                        vErrors.push(err135);
                      }
                      errors++;
                    }
                  } else {
                    const err136 = {};
                    if (vErrors === null) {
                      vErrors = [err136];
                    } else {
                      vErrors.push(err136);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs152 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.ship_gate.policy"] = true;
                  }
                }
                const _errs154 = errors;
                if (errors === _errs154) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing53;
                    if (data9["project.boundary"] === undefined && (missing53 = "project.boundary")) {
                      const err137 = {};
                      if (vErrors === null) {
                        vErrors = [err137];
                      } else {
                        vErrors.push(err137);
                      }
                      errors++;
                    }
                  } else {
                    const err138 = {};
                    if (vErrors === null) {
                      vErrors = [err138];
                    } else {
                      vErrors.push(err138);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs154 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.boundary"] = true;
                  }
                }
                const _errs156 = errors;
                if (errors === _errs156) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing54;
                    if (data9["project.trust.sources"] === undefined && (missing54 = "project.trust.sources")) {
                      const err139 = {};
                      if (vErrors === null) {
                        vErrors = [err139];
                      } else {
                        vErrors.push(err139);
                      }
                      errors++;
                    }
                  } else {
                    const err140 = {};
                    if (vErrors === null) {
                      vErrors = [err140];
                    } else {
                      vErrors.push(err140);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs156 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.trust.sources"] = true;
                  }
                }
                const _errs158 = errors;
                if (errors === _errs158) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing55;
                    if (data9["taint.pinned_dependencies"] === undefined && (missing55 = "taint.pinned_dependencies")) {
                      const err141 = {};
                      if (vErrors === null) {
                        vErrors = [err141];
                      } else {
                        vErrors.push(err141);
                      }
                      errors++;
                    }
                  } else {
                    const err142 = {};
                    if (vErrors === null) {
                      vErrors = [err142];
                    } else {
                      vErrors.push(err142);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs158 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["taint.pinned_dependencies"] = true;
                  }
                }
                const _errs160 = errors;
                if (errors === _errs160) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing56;
                    if (data9["ci.tainted_mode"] === undefined && (missing56 = "ci.tainted_mode")) {
                      const err143 = {};
                      if (vErrors === null) {
                        vErrors = [err143];
                      } else {
                        vErrors.push(err143);
                      }
                      errors++;
                    }
                  } else {
                    const err144 = {};
                    if (vErrors === null) {
                      vErrors = [err144];
                    } else {
                      vErrors.push(err144);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs160 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["ci.tainted_mode"] = true;
                  }
                }
                const _errs162 = errors;
                if (errors === _errs162) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing57;
                    if (data9["project.ci.runners"] === undefined && (missing57 = "project.ci.runners")) {
                      const err145 = {};
                      if (vErrors === null) {
                        vErrors = [err145];
                      } else {
                        vErrors.push(err145);
                      }
                      errors++;
                    }
                  } else {
                    const err146 = {};
                    if (vErrors === null) {
                      vErrors = [err146];
                    } else {
                      vErrors.push(err146);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs162 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.ci.runners"] = true;
                  }
                }
                const _errs164 = errors;
                if (errors === _errs164) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing58;
                    if (data9["research.sensitive_web"] === undefined && (missing58 = "research.sensitive_web")) {
                      const err147 = {};
                      if (vErrors === null) {
                        vErrors = [err147];
                      } else {
                        vErrors.push(err147);
                      }
                      errors++;
                    }
                  } else {
                    const err148 = {};
                    if (vErrors === null) {
                      vErrors = [err148];
                    } else {
                      vErrors.push(err148);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs164 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["research.sensitive_web"] = true;
                  }
                }
                const _errs166 = errors;
                if (errors === _errs166) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing59;
                    if (
                      data9["research.release.max_bytes"] === undefined &&
                      (missing59 = "research.release.max_bytes")
                    ) {
                      const err149 = {};
                      if (vErrors === null) {
                        vErrors = [err149];
                      } else {
                        vErrors.push(err149);
                      }
                      errors++;
                    }
                  } else {
                    const err150 = {};
                    if (vErrors === null) {
                      vErrors = [err150];
                    } else {
                      vErrors.push(err150);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs166 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["research.release.max_bytes"] = true;
                  }
                }
                const _errs168 = errors;
                if (errors === _errs168) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing60;
                    if (data9["research.trusted_origins"] === undefined && (missing60 = "research.trusted_origins")) {
                      const err151 = {};
                      if (vErrors === null) {
                        vErrors = [err151];
                      } else {
                        vErrors.push(err151);
                      }
                      errors++;
                    }
                  } else {
                    const err152 = {};
                    if (vErrors === null) {
                      vErrors = [err152];
                    } else {
                      vErrors.push(err152);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs168 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["research.trusted_origins"] = true;
                  }
                }
                const _errs170 = errors;
                if (errors === _errs170) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing61;
                    if (data9["policy.research.mode"] === undefined && (missing61 = "policy.research.mode")) {
                      const err153 = {};
                      if (vErrors === null) {
                        vErrors = [err153];
                      } else {
                        vErrors.push(err153);
                      }
                      errors++;
                    }
                  } else {
                    const err154 = {};
                    if (vErrors === null) {
                      vErrors = [err154];
                    } else {
                      vErrors.push(err154);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs170 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["policy.research.mode"] = true;
                  }
                }
                const _errs172 = errors;
                if (errors === _errs172) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing62;
                    if (data9["secrets.on_detect"] === undefined && (missing62 = "secrets.on_detect")) {
                      const err155 = {};
                      if (vErrors === null) {
                        vErrors = [err155];
                      } else {
                        vErrors.push(err155);
                      }
                      errors++;
                    }
                  } else {
                    const err156 = {};
                    if (vErrors === null) {
                      vErrors = [err156];
                    } else {
                      vErrors.push(err156);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs172 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["secrets.on_detect"] = true;
                  }
                }
                const _errs174 = errors;
                if (errors === _errs174) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing63;
                    if (
                      data9["project.knowledge.shared_scopes"] === undefined &&
                      (missing63 = "project.knowledge.shared_scopes")
                    ) {
                      const err157 = {};
                      if (vErrors === null) {
                        vErrors = [err157];
                      } else {
                        vErrors.push(err157);
                      }
                      errors++;
                    }
                  } else {
                    const err158 = {};
                    if (vErrors === null) {
                      vErrors = [err158];
                    } else {
                      vErrors.push(err158);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs174 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["project.knowledge.shared_scopes"] = true;
                  }
                }
                const _errs176 = errors;
                if (errors === _errs176) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing64;
                    if (data9["decide.thresholds.{kind}"] === undefined && (missing64 = "decide.thresholds.{kind}")) {
                      const err159 = {};
                      if (vErrors === null) {
                        vErrors = [err159];
                      } else {
                        vErrors.push(err159);
                      }
                      errors++;
                    }
                  } else {
                    const err160 = {};
                    if (vErrors === null) {
                      vErrors = [err160];
                    } else {
                      vErrors.push(err160);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs176 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["decide.thresholds.{kind}"] = true;
                  }
                }
                const _errs178 = errors;
                if (errors === _errs178) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing65;
                    if (
                      data9["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing65 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err161 = {};
                      if (vErrors === null) {
                        vErrors = [err161];
                      } else {
                        vErrors.push(err161);
                      }
                      errors++;
                    }
                  } else {
                    const err162 = {};
                    if (vErrors === null) {
                      vErrors = [err162];
                    } else {
                      vErrors.push(err162);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs178 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs180 = errors;
                if (errors === _errs180) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing66;
                    if (
                      data9["auth.allow_token_in_sandbox.claude"] === undefined &&
                      (missing66 = "auth.allow_token_in_sandbox.claude")
                    ) {
                      const err163 = {};
                      if (vErrors === null) {
                        vErrors = [err163];
                      } else {
                        vErrors.push(err163);
                      }
                      errors++;
                    }
                  } else {
                    const err164 = {};
                    if (vErrors === null) {
                      vErrors = [err164];
                    } else {
                      vErrors.push(err164);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs180 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["auth.allow_token_in_sandbox.claude"] = true;
                  }
                }
                const _errs182 = errors;
                if (errors === _errs182) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing67;
                    if (
                      data9["auth.allow_token_in_sandbox.codex"] === undefined &&
                      (missing67 = "auth.allow_token_in_sandbox.codex")
                    ) {
                      const err165 = {};
                      if (vErrors === null) {
                        vErrors = [err165];
                      } else {
                        vErrors.push(err165);
                      }
                      errors++;
                    }
                  } else {
                    const err166 = {};
                    if (vErrors === null) {
                      vErrors = [err166];
                    } else {
                      vErrors.push(err166);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs182 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["auth.allow_token_in_sandbox.codex"] = true;
                  }
                }
                const _errs184 = errors;
                if (errors === _errs184) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing68;
                    if (
                      data9["auth.allow_token_in_sandbox.agy"] === undefined &&
                      (missing68 = "auth.allow_token_in_sandbox.agy")
                    ) {
                      const err167 = {};
                      if (vErrors === null) {
                        vErrors = [err167];
                      } else {
                        vErrors.push(err167);
                      }
                      errors++;
                    }
                  } else {
                    const err168 = {};
                    if (vErrors === null) {
                      vErrors = [err168];
                    } else {
                      vErrors.push(err168);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs184 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["auth.allow_token_in_sandbox.agy"] = true;
                  }
                }
                const _errs186 = errors;
                if (errors === _errs186) {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    let missing69;
                    if (data9["decide.hosted.enabled"] === undefined && (missing69 = "decide.hosted.enabled")) {
                      const err169 = {};
                      if (vErrors === null) {
                        vErrors = [err169];
                      } else {
                        vErrors.push(err169);
                      }
                      errors++;
                    }
                  } else {
                    const err170 = {};
                    if (vErrors === null) {
                      vErrors = [err170];
                    } else {
                      vErrors.push(err170);
                    }
                    errors++;
                  }
                }
                var _valid5 = _errs186 === errors;
                valid21 = valid21 || _valid5;
                if (_valid5) {
                  if (props5 !== true) {
                    props5 = props5 || {};
                    props5["decide.hosted.enabled"] = true;
                  }
                }
                if (!valid21) {
                  const err171 = {};
                  if (vErrors === null) {
                    vErrors = [err171];
                  } else {
                    vErrors.push(err171);
                  }
                  errors++;
                } else {
                  errors = _errs107;
                  if (vErrors !== null) {
                    if (_errs107) {
                      vErrors.length = _errs107;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err172 = {};
            if (vErrors === null) {
              vErrors = [err172];
            } else {
              vErrors.push(err172);
            }
            errors++;
          }
        }
        var valid19 = _errs103 === errors;
        if (valid19) {
          const err173 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err173];
          } else {
            vErrors.push(err173);
          }
          errors++;
        } else {
          errors = _errs102;
          if (vErrors !== null) {
            if (_errs102) {
              vErrors.length = _errs102;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid4 = _errs101 === errors;
        valid18 = valid18 || _valid4;
        const _errs188 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err174 = {
              instancePath,
              schemaPath: "#/oneOf/1/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err174];
            } else {
              vErrors.push(err174);
            }
            errors++;
          }
        } else {
          const err175 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err175];
          } else {
            vErrors.push(err175);
          }
          errors++;
        }
        var _valid4 = _errs188 === errors;
        valid18 = valid18 || _valid4;
        if (_valid4) {
          var props6 = {};
          props6.stepUpProof = true;
        }
        if (!valid18) {
          const err176 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err176];
          } else {
            vErrors.push(err176);
          }
          errors++;
        } else {
          errors = _errs100;
          if (vErrors !== null) {
            if (_errs100) {
              vErrors.length = _errs100;
            } else {
              vErrors = null;
            }
          }
        }
        const _errs191 = errors;
        let valid22 = false;
        const _errs192 = errors;
        const _errs193 = errors;
        const _errs194 = errors;
        if (errors === _errs194) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing70;
            if (data.patch === undefined && (missing70 = "patch")) {
              const err177 = {};
              if (vErrors === null) {
                vErrors = [err177];
              } else {
                vErrors.push(err177);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data10 = data.patch;
                if (!(data10 && typeof data10 == "object" && !Array.isArray(data10))) {
                  const err178 = {};
                  if (vErrors === null) {
                    vErrors = [err178];
                  } else {
                    vErrors.push(err178);
                  }
                  errors++;
                }
                const _errs198 = errors;
                let valid25 = false;
                const _errs199 = errors;
                if (errors === _errs199) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing71;
                    if (
                      data10["policy.approval.t2_quorum_allowed"] === undefined &&
                      (missing71 = "policy.approval.t2_quorum_allowed")
                    ) {
                      const err179 = {};
                      if (vErrors === null) {
                        vErrors = [err179];
                      } else {
                        vErrors.push(err179);
                      }
                      errors++;
                    }
                  } else {
                    const err180 = {};
                    if (vErrors === null) {
                      vErrors = [err180];
                    } else {
                      vErrors.push(err180);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs199 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  var props7 = {};
                  props7["policy.approval.t2_quorum_allowed"] = true;
                }
                const _errs201 = errors;
                if (errors === _errs201) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing72;
                    if (
                      data10["approvals.structured_facts_model"] === undefined &&
                      (missing72 = "approvals.structured_facts_model")
                    ) {
                      const err181 = {};
                      if (vErrors === null) {
                        vErrors = [err181];
                      } else {
                        vErrors.push(err181);
                      }
                      errors++;
                    }
                  } else {
                    const err182 = {};
                    if (vErrors === null) {
                      vErrors = [err182];
                    } else {
                      vErrors.push(err182);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs201 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["approvals.structured_facts_model"] = true;
                  }
                }
                const _errs203 = errors;
                if (errors === _errs203) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing73;
                    if (data10["project.ship_gate.policy"] === undefined && (missing73 = "project.ship_gate.policy")) {
                      const err183 = {};
                      if (vErrors === null) {
                        vErrors = [err183];
                      } else {
                        vErrors.push(err183);
                      }
                      errors++;
                    }
                  } else {
                    const err184 = {};
                    if (vErrors === null) {
                      vErrors = [err184];
                    } else {
                      vErrors.push(err184);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs203 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["project.ship_gate.policy"] = true;
                  }
                }
                const _errs205 = errors;
                if (errors === _errs205) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing74;
                    if (data10["secrets.on_detect"] === undefined && (missing74 = "secrets.on_detect")) {
                      const err185 = {};
                      if (vErrors === null) {
                        vErrors = [err185];
                      } else {
                        vErrors.push(err185);
                      }
                      errors++;
                    }
                  } else {
                    const err186 = {};
                    if (vErrors === null) {
                      vErrors = [err186];
                    } else {
                      vErrors.push(err186);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs205 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["secrets.on_detect"] = true;
                  }
                }
                const _errs207 = errors;
                if (errors === _errs207) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing75;
                    if (
                      data10["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing75 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err187 = {};
                      if (vErrors === null) {
                        vErrors = [err187];
                      } else {
                        vErrors.push(err187);
                      }
                      errors++;
                    }
                  } else {
                    const err188 = {};
                    if (vErrors === null) {
                      vErrors = [err188];
                    } else {
                      vErrors.push(err188);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs207 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs209 = errors;
                if (errors === _errs209) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing76;
                    if (
                      data10["auth.allow_token_in_sandbox.claude"] === undefined &&
                      (missing76 = "auth.allow_token_in_sandbox.claude")
                    ) {
                      const err189 = {};
                      if (vErrors === null) {
                        vErrors = [err189];
                      } else {
                        vErrors.push(err189);
                      }
                      errors++;
                    }
                  } else {
                    const err190 = {};
                    if (vErrors === null) {
                      vErrors = [err190];
                    } else {
                      vErrors.push(err190);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs209 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["auth.allow_token_in_sandbox.claude"] = true;
                  }
                }
                const _errs211 = errors;
                if (errors === _errs211) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing77;
                    if (
                      data10["auth.allow_token_in_sandbox.codex"] === undefined &&
                      (missing77 = "auth.allow_token_in_sandbox.codex")
                    ) {
                      const err191 = {};
                      if (vErrors === null) {
                        vErrors = [err191];
                      } else {
                        vErrors.push(err191);
                      }
                      errors++;
                    }
                  } else {
                    const err192 = {};
                    if (vErrors === null) {
                      vErrors = [err192];
                    } else {
                      vErrors.push(err192);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs211 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["auth.allow_token_in_sandbox.codex"] = true;
                  }
                }
                const _errs213 = errors;
                if (errors === _errs213) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing78;
                    if (
                      data10["auth.allow_token_in_sandbox.agy"] === undefined &&
                      (missing78 = "auth.allow_token_in_sandbox.agy")
                    ) {
                      const err193 = {};
                      if (vErrors === null) {
                        vErrors = [err193];
                      } else {
                        vErrors.push(err193);
                      }
                      errors++;
                    }
                  } else {
                    const err194 = {};
                    if (vErrors === null) {
                      vErrors = [err194];
                    } else {
                      vErrors.push(err194);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs213 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["auth.allow_token_in_sandbox.agy"] = true;
                  }
                }
                const _errs215 = errors;
                if (errors === _errs215) {
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    let missing79;
                    if (data10["decide.hosted.enabled"] === undefined && (missing79 = "decide.hosted.enabled")) {
                      const err195 = {};
                      if (vErrors === null) {
                        vErrors = [err195];
                      } else {
                        vErrors.push(err195);
                      }
                      errors++;
                    }
                  } else {
                    const err196 = {};
                    if (vErrors === null) {
                      vErrors = [err196];
                    } else {
                      vErrors.push(err196);
                    }
                    errors++;
                  }
                }
                var _valid7 = _errs215 === errors;
                valid25 = valid25 || _valid7;
                if (_valid7) {
                  if (props7 !== true) {
                    props7 = props7 || {};
                    props7["decide.hosted.enabled"] = true;
                  }
                }
                if (!valid25) {
                  const err197 = {};
                  if (vErrors === null) {
                    vErrors = [err197];
                  } else {
                    vErrors.push(err197);
                  }
                  errors++;
                } else {
                  errors = _errs198;
                  if (vErrors !== null) {
                    if (_errs198) {
                      vErrors.length = _errs198;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err198 = {};
            if (vErrors === null) {
              vErrors = [err198];
            } else {
              vErrors.push(err198);
            }
            errors++;
          }
        }
        var valid23 = _errs194 === errors;
        if (valid23) {
          const err199 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/1/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err199];
          } else {
            vErrors.push(err199);
          }
          errors++;
        } else {
          errors = _errs193;
          if (vErrors !== null) {
            if (_errs193) {
              vErrors.length = _errs193;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid6 = _errs192 === errors;
        valid22 = valid22 || _valid6;
        const _errs217 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.privilegedGrantRef === undefined) {
            const err200 = {
              instancePath,
              schemaPath: "#/oneOf/1/allOf/1/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "privilegedGrantRef" },
              message: "must have required property '" + "privilegedGrantRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err200];
            } else {
              vErrors.push(err200);
            }
            errors++;
          }
        } else {
          const err201 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/1/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err201];
          } else {
            vErrors.push(err201);
          }
          errors++;
        }
        var _valid6 = _errs217 === errors;
        valid22 = valid22 || _valid6;
        if (_valid6) {
          var props8 = {};
          props8.privilegedGrantRef = true;
        }
        if (!valid22) {
          const err202 = {
            instancePath,
            schemaPath: "#/oneOf/1/allOf/1/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err202];
          } else {
            vErrors.push(err202);
          }
          errors++;
        } else {
          errors = _errs191;
          if (vErrors !== null) {
            if (_errs191) {
              vErrors.length = _errs191;
            } else {
              vErrors = null;
            }
          }
        }
        if (props6 !== true && props8 !== undefined) {
          if (props8 === true) {
            props6 = true;
          } else {
            props6 = props6 || {};
            Object.assign(props6, props8);
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err203 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err203];
            } else {
              vErrors.push(err203);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err204 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err204];
            } else {
              vErrors.push(err204);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err205 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err205];
            } else {
              vErrors.push(err205);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err206 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err206];
            } else {
              vErrors.push(err206);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err207 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err207];
            } else {
              vErrors.push(err207);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "commandId" ||
                key1 === "layer" ||
                key1 === "scopeId" ||
                key1 === "expectedRevision" ||
                key1 === "patch" ||
                key1 === "privilegedGrantRef" ||
                key1 === "stepUpProof"
              )
            ) {
              const err208 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err208];
              } else {
                vErrors.push(err208);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data11 = data.commandId;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err209 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err209];
                } else {
                  vErrors.push(err209);
                }
                errors++;
              }
            } else {
              const err210 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err210];
              } else {
                vErrors.push(err210);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("user" !== data.layer) {
              const err211 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/1/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "user" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err211];
              } else {
                vErrors.push(err211);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            if ("_instance" !== data.scopeId) {
              const err212 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "#/oneOf/1/properties/scopeId/const",
                keyword: "const",
                params: { allowedValue: "_instance" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err212];
              } else {
                vErrors.push(err212);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data14 = data.expectedRevision;
            if (!(typeof data14 == "number" && !(data14 % 1) && !isNaN(data14) && isFinite(data14))) {
              const err213 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/1/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err213];
              } else {
                vErrors.push(err213);
              }
              errors++;
            }
            if (typeof data14 == "number" && isFinite(data14)) {
              if (data14 > 9007199254740991 || isNaN(data14)) {
                const err214 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/1/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err214];
                } else {
                  vErrors.push(err214);
                }
                errors++;
              }
              if (data14 < 0 || isNaN(data14)) {
                const err215 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/1/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err215];
                } else {
                  vErrors.push(err215);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate35(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data16 = data.privilegedGrantRef;
            if (typeof data16 === "string") {
              if (!pattern4.test(data16)) {
                const err216 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err216];
                } else {
                  vErrors.push(err216);
                }
                errors++;
              }
            } else {
              const err217 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err217];
              } else {
                vErrors.push(err217);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data17 = data.stepUpProof;
            if (typeof data17 === "string") {
              if (!pattern4.test(data17)) {
                const err218 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err218];
                } else {
                  vErrors.push(err218);
                }
                errors++;
              }
            } else {
              const err219 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err219];
              } else {
                vErrors.push(err219);
              }
              errors++;
            }
          }
        } else {
          const err220 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err220];
          } else {
            vErrors.push(err220);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else if (tag0 === "project") {
        const _errs237 = errors;
        let valid32 = false;
        const _errs238 = errors;
        const _errs239 = errors;
        const _errs240 = errors;
        if (errors === _errs240) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing80;
            if (data.patch === undefined && (missing80 = "patch")) {
              const err221 = {};
              if (vErrors === null) {
                vErrors = [err221];
              } else {
                vErrors.push(err221);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data18 = data.patch;
                if (!(data18 && typeof data18 == "object" && !Array.isArray(data18))) {
                  const err222 = {};
                  if (vErrors === null) {
                    vErrors = [err222];
                  } else {
                    vErrors.push(err222);
                  }
                  errors++;
                }
                const _errs244 = errors;
                let valid35 = false;
                const _errs245 = errors;
                if (errors === _errs245) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing81;
                    if (data18["project.skills.source"] === undefined && (missing81 = "project.skills.source")) {
                      const err223 = {};
                      if (vErrors === null) {
                        vErrors = [err223];
                      } else {
                        vErrors.push(err223);
                      }
                      errors++;
                    }
                  } else {
                    const err224 = {};
                    if (vErrors === null) {
                      vErrors = [err224];
                    } else {
                      vErrors.push(err224);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs245 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  var props9 = {};
                  props9["project.skills.source"] = true;
                }
                const _errs247 = errors;
                if (errors === _errs247) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing82;
                    if (
                      data18["pack.work_type.{id}.migrate_in_flight"] === undefined &&
                      (missing82 = "pack.work_type.{id}.migrate_in_flight")
                    ) {
                      const err225 = {};
                      if (vErrors === null) {
                        vErrors = [err225];
                      } else {
                        vErrors.push(err225);
                      }
                      errors++;
                    }
                  } else {
                    const err226 = {};
                    if (vErrors === null) {
                      vErrors = [err226];
                    } else {
                      vErrors.push(err226);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs247 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["pack.work_type.{id}.migrate_in_flight"] = true;
                  }
                }
                const _errs249 = errors;
                if (errors === _errs249) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing83;
                    if (
                      data18["user.release.canary_scope"] === undefined &&
                      (missing83 = "user.release.canary_scope")
                    ) {
                      const err227 = {};
                      if (vErrors === null) {
                        vErrors = [err227];
                      } else {
                        vErrors.push(err227);
                      }
                      errors++;
                    }
                  } else {
                    const err228 = {};
                    if (vErrors === null) {
                      vErrors = [err228];
                    } else {
                      vErrors.push(err228);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs249 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["user.release.canary_scope"] = true;
                  }
                }
                const _errs251 = errors;
                if (errors === _errs251) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing84;
                    if (
                      data18["project.intake.untrusted_comments"] === undefined &&
                      (missing84 = "project.intake.untrusted_comments")
                    ) {
                      const err229 = {};
                      if (vErrors === null) {
                        vErrors = [err229];
                      } else {
                        vErrors.push(err229);
                      }
                      errors++;
                    }
                  } else {
                    const err230 = {};
                    if (vErrors === null) {
                      vErrors = [err230];
                    } else {
                      vErrors.push(err230);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs251 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.intake.untrusted_comments"] = true;
                  }
                }
                const _errs253 = errors;
                if (errors === _errs253) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing85;
                    if (
                      data18["project.release.on_partial"] === undefined &&
                      (missing85 = "project.release.on_partial")
                    ) {
                      const err231 = {};
                      if (vErrors === null) {
                        vErrors = [err231];
                      } else {
                        vErrors.push(err231);
                      }
                      errors++;
                    }
                  } else {
                    const err232 = {};
                    if (vErrors === null) {
                      vErrors = [err232];
                    } else {
                      vErrors.push(err232);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs253 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.release.on_partial"] = true;
                  }
                }
                const _errs255 = errors;
                if (errors === _errs255) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing86;
                    if (
                      data18["project.incident.auto_rollback"] === undefined &&
                      (missing86 = "project.incident.auto_rollback")
                    ) {
                      const err233 = {};
                      if (vErrors === null) {
                        vErrors = [err233];
                      } else {
                        vErrors.push(err233);
                      }
                      errors++;
                    }
                  } else {
                    const err234 = {};
                    if (vErrors === null) {
                      vErrors = [err234];
                    } else {
                      vErrors.push(err234);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs255 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.incident.auto_rollback"] = true;
                  }
                }
                const _errs257 = errors;
                if (errors === _errs257) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing87;
                    if (data18["channel.spawn_on_ask"] === undefined && (missing87 = "channel.spawn_on_ask")) {
                      const err235 = {};
                      if (vErrors === null) {
                        vErrors = [err235];
                      } else {
                        vErrors.push(err235);
                      }
                      errors++;
                    }
                  } else {
                    const err236 = {};
                    if (vErrors === null) {
                      vErrors = [err236];
                    } else {
                      vErrors.push(err236);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs257 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["channel.spawn_on_ask"] = true;
                  }
                }
                const _errs259 = errors;
                if (errors === _errs259) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing88;
                    if (
                      data18["project.channel.steer_from_roles"] === undefined &&
                      (missing88 = "project.channel.steer_from_roles")
                    ) {
                      const err237 = {};
                      if (vErrors === null) {
                        vErrors = [err237];
                      } else {
                        vErrors.push(err237);
                      }
                      errors++;
                    }
                  } else {
                    const err238 = {};
                    if (vErrors === null) {
                      vErrors = [err238];
                    } else {
                      vErrors.push(err238);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs259 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.channel.steer_from_roles"] = true;
                  }
                }
                const _errs261 = errors;
                if (errors === _errs261) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing89;
                    if (
                      data18["project.attach.interactive_allowed"] === undefined &&
                      (missing89 = "project.attach.interactive_allowed")
                    ) {
                      const err239 = {};
                      if (vErrors === null) {
                        vErrors = [err239];
                      } else {
                        vErrors.push(err239);
                      }
                      errors++;
                    }
                  } else {
                    const err240 = {};
                    if (vErrors === null) {
                      vErrors = [err240];
                    } else {
                      vErrors.push(err240);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs261 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.attach.interactive_allowed"] = true;
                  }
                }
                const _errs263 = errors;
                if (errors === _errs263) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing90;
                    if (data18["session.tools"] === undefined && (missing90 = "session.tools")) {
                      const err241 = {};
                      if (vErrors === null) {
                        vErrors = [err241];
                      } else {
                        vErrors.push(err241);
                      }
                      errors++;
                    }
                  } else {
                    const err242 = {};
                    if (vErrors === null) {
                      vErrors = [err242];
                    } else {
                      vErrors.push(err242);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs263 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["session.tools"] = true;
                  }
                }
                const _errs265 = errors;
                if (errors === _errs265) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing91;
                    if (data18["policy.preset"] === undefined && (missing91 = "policy.preset")) {
                      const err243 = {};
                      if (vErrors === null) {
                        vErrors = [err243];
                      } else {
                        vErrors.push(err243);
                      }
                      errors++;
                    }
                  } else {
                    const err244 = {};
                    if (vErrors === null) {
                      vErrors = [err244];
                    } else {
                      vErrors.push(err244);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs265 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.preset"] = true;
                  }
                }
                const _errs267 = errors;
                if (errors === _errs267) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing92;
                    if (data18["policy.hard_deny"] === undefined && (missing92 = "policy.hard_deny")) {
                      const err245 = {};
                      if (vErrors === null) {
                        vErrors = [err245];
                      } else {
                        vErrors.push(err245);
                      }
                      errors++;
                    }
                  } else {
                    const err246 = {};
                    if (vErrors === null) {
                      vErrors = [err246];
                    } else {
                      vErrors.push(err246);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs267 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.hard_deny"] = true;
                  }
                }
                const _errs269 = errors;
                if (errors === _errs269) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing93;
                    if (data18["policy.protected_paths"] === undefined && (missing93 = "policy.protected_paths")) {
                      const err247 = {};
                      if (vErrors === null) {
                        vErrors = [err247];
                      } else {
                        vErrors.push(err247);
                      }
                      errors++;
                    }
                  } else {
                    const err248 = {};
                    if (vErrors === null) {
                      vErrors = [err248];
                    } else {
                      vErrors.push(err248);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs269 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.protected_paths"] = true;
                  }
                }
                const _errs271 = errors;
                if (errors === _errs271) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing94;
                    if (
                      data18["policy.approval.action_ttl"] === undefined &&
                      (missing94 = "policy.approval.action_ttl")
                    ) {
                      const err249 = {};
                      if (vErrors === null) {
                        vErrors = [err249];
                      } else {
                        vErrors.push(err249);
                      }
                      errors++;
                    }
                  } else {
                    const err250 = {};
                    if (vErrors === null) {
                      vErrors = [err250];
                    } else {
                      vErrors.push(err250);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs271 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.approval.action_ttl"] = true;
                  }
                }
                const _errs273 = errors;
                if (errors === _errs273) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing95;
                    if (
                      data18["policy.approval.t2_quorum_allowed"] === undefined &&
                      (missing95 = "policy.approval.t2_quorum_allowed")
                    ) {
                      const err251 = {};
                      if (vErrors === null) {
                        vErrors = [err251];
                      } else {
                        vErrors.push(err251);
                      }
                      errors++;
                    }
                  } else {
                    const err252 = {};
                    if (vErrors === null) {
                      vErrors = [err252];
                    } else {
                      vErrors.push(err252);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs273 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.approval.t2_quorum_allowed"] = true;
                  }
                }
                const _errs275 = errors;
                if (errors === _errs275) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing96;
                    if (data18["approvals.approver"] === undefined && (missing96 = "approvals.approver")) {
                      const err253 = {};
                      if (vErrors === null) {
                        vErrors = [err253];
                      } else {
                        vErrors.push(err253);
                      }
                      errors++;
                    }
                  } else {
                    const err254 = {};
                    if (vErrors === null) {
                      vErrors = [err254];
                    } else {
                      vErrors.push(err254);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs275 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["approvals.approver"] = true;
                  }
                }
                const _errs277 = errors;
                if (errors === _errs277) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing97;
                    if (data18["project.ship_gate.policy"] === undefined && (missing97 = "project.ship_gate.policy")) {
                      const err255 = {};
                      if (vErrors === null) {
                        vErrors = [err255];
                      } else {
                        vErrors.push(err255);
                      }
                      errors++;
                    }
                  } else {
                    const err256 = {};
                    if (vErrors === null) {
                      vErrors = [err256];
                    } else {
                      vErrors.push(err256);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs277 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.ship_gate.policy"] = true;
                  }
                }
                const _errs279 = errors;
                if (errors === _errs279) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing98;
                    if (data18["project.boundary"] === undefined && (missing98 = "project.boundary")) {
                      const err257 = {};
                      if (vErrors === null) {
                        vErrors = [err257];
                      } else {
                        vErrors.push(err257);
                      }
                      errors++;
                    }
                  } else {
                    const err258 = {};
                    if (vErrors === null) {
                      vErrors = [err258];
                    } else {
                      vErrors.push(err258);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs279 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.boundary"] = true;
                  }
                }
                const _errs281 = errors;
                if (errors === _errs281) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing99;
                    if (data18["project.trust.sources"] === undefined && (missing99 = "project.trust.sources")) {
                      const err259 = {};
                      if (vErrors === null) {
                        vErrors = [err259];
                      } else {
                        vErrors.push(err259);
                      }
                      errors++;
                    }
                  } else {
                    const err260 = {};
                    if (vErrors === null) {
                      vErrors = [err260];
                    } else {
                      vErrors.push(err260);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs281 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.trust.sources"] = true;
                  }
                }
                const _errs283 = errors;
                if (errors === _errs283) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing100;
                    if (
                      data18["taint.pinned_dependencies"] === undefined &&
                      (missing100 = "taint.pinned_dependencies")
                    ) {
                      const err261 = {};
                      if (vErrors === null) {
                        vErrors = [err261];
                      } else {
                        vErrors.push(err261);
                      }
                      errors++;
                    }
                  } else {
                    const err262 = {};
                    if (vErrors === null) {
                      vErrors = [err262];
                    } else {
                      vErrors.push(err262);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs283 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["taint.pinned_dependencies"] = true;
                  }
                }
                const _errs285 = errors;
                if (errors === _errs285) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing101;
                    if (data18["ci.tainted_mode"] === undefined && (missing101 = "ci.tainted_mode")) {
                      const err263 = {};
                      if (vErrors === null) {
                        vErrors = [err263];
                      } else {
                        vErrors.push(err263);
                      }
                      errors++;
                    }
                  } else {
                    const err264 = {};
                    if (vErrors === null) {
                      vErrors = [err264];
                    } else {
                      vErrors.push(err264);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs285 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["ci.tainted_mode"] = true;
                  }
                }
                const _errs287 = errors;
                if (errors === _errs287) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing102;
                    if (data18["project.ci.runners"] === undefined && (missing102 = "project.ci.runners")) {
                      const err265 = {};
                      if (vErrors === null) {
                        vErrors = [err265];
                      } else {
                        vErrors.push(err265);
                      }
                      errors++;
                    }
                  } else {
                    const err266 = {};
                    if (vErrors === null) {
                      vErrors = [err266];
                    } else {
                      vErrors.push(err266);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs287 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.ci.runners"] = true;
                  }
                }
                const _errs289 = errors;
                if (errors === _errs289) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing103;
                    if (data18["research.sensitive_web"] === undefined && (missing103 = "research.sensitive_web")) {
                      const err267 = {};
                      if (vErrors === null) {
                        vErrors = [err267];
                      } else {
                        vErrors.push(err267);
                      }
                      errors++;
                    }
                  } else {
                    const err268 = {};
                    if (vErrors === null) {
                      vErrors = [err268];
                    } else {
                      vErrors.push(err268);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs289 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["research.sensitive_web"] = true;
                  }
                }
                const _errs291 = errors;
                if (errors === _errs291) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing104;
                    if (
                      data18["research.release.max_bytes"] === undefined &&
                      (missing104 = "research.release.max_bytes")
                    ) {
                      const err269 = {};
                      if (vErrors === null) {
                        vErrors = [err269];
                      } else {
                        vErrors.push(err269);
                      }
                      errors++;
                    }
                  } else {
                    const err270 = {};
                    if (vErrors === null) {
                      vErrors = [err270];
                    } else {
                      vErrors.push(err270);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs291 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["research.release.max_bytes"] = true;
                  }
                }
                const _errs293 = errors;
                if (errors === _errs293) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing105;
                    if (data18["research.trusted_origins"] === undefined && (missing105 = "research.trusted_origins")) {
                      const err271 = {};
                      if (vErrors === null) {
                        vErrors = [err271];
                      } else {
                        vErrors.push(err271);
                      }
                      errors++;
                    }
                  } else {
                    const err272 = {};
                    if (vErrors === null) {
                      vErrors = [err272];
                    } else {
                      vErrors.push(err272);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs293 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["research.trusted_origins"] = true;
                  }
                }
                const _errs295 = errors;
                if (errors === _errs295) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing106;
                    if (data18["policy.research.mode"] === undefined && (missing106 = "policy.research.mode")) {
                      const err273 = {};
                      if (vErrors === null) {
                        vErrors = [err273];
                      } else {
                        vErrors.push(err273);
                      }
                      errors++;
                    }
                  } else {
                    const err274 = {};
                    if (vErrors === null) {
                      vErrors = [err274];
                    } else {
                      vErrors.push(err274);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs295 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.research.mode"] = true;
                  }
                }
                const _errs297 = errors;
                if (errors === _errs297) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing107;
                    if (data18["secrets.on_detect"] === undefined && (missing107 = "secrets.on_detect")) {
                      const err275 = {};
                      if (vErrors === null) {
                        vErrors = [err275];
                      } else {
                        vErrors.push(err275);
                      }
                      errors++;
                    }
                  } else {
                    const err276 = {};
                    if (vErrors === null) {
                      vErrors = [err276];
                    } else {
                      vErrors.push(err276);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs297 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["secrets.on_detect"] = true;
                  }
                }
                const _errs299 = errors;
                if (errors === _errs299) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing108;
                    if (
                      data18["project.knowledge.shared_scopes"] === undefined &&
                      (missing108 = "project.knowledge.shared_scopes")
                    ) {
                      const err277 = {};
                      if (vErrors === null) {
                        vErrors = [err277];
                      } else {
                        vErrors.push(err277);
                      }
                      errors++;
                    }
                  } else {
                    const err278 = {};
                    if (vErrors === null) {
                      vErrors = [err278];
                    } else {
                      vErrors.push(err278);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs299 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["project.knowledge.shared_scopes"] = true;
                  }
                }
                const _errs301 = errors;
                if (errors === _errs301) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing109;
                    if (data18["decide.thresholds.{kind}"] === undefined && (missing109 = "decide.thresholds.{kind}")) {
                      const err279 = {};
                      if (vErrors === null) {
                        vErrors = [err279];
                      } else {
                        vErrors.push(err279);
                      }
                      errors++;
                    }
                  } else {
                    const err280 = {};
                    if (vErrors === null) {
                      vErrors = [err280];
                    } else {
                      vErrors.push(err280);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs301 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["decide.thresholds.{kind}"] = true;
                  }
                }
                const _errs303 = errors;
                if (errors === _errs303) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing110;
                    if (
                      data18["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing110 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err281 = {};
                      if (vErrors === null) {
                        vErrors = [err281];
                      } else {
                        vErrors.push(err281);
                      }
                      errors++;
                    }
                  } else {
                    const err282 = {};
                    if (vErrors === null) {
                      vErrors = [err282];
                    } else {
                      vErrors.push(err282);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs303 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs305 = errors;
                if (errors === _errs305) {
                  if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                    let missing111;
                    if (data18["policy.widen.{ruleId}"] === undefined && (missing111 = "policy.widen.{ruleId}")) {
                      const err283 = {};
                      if (vErrors === null) {
                        vErrors = [err283];
                      } else {
                        vErrors.push(err283);
                      }
                      errors++;
                    }
                  } else {
                    const err284 = {};
                    if (vErrors === null) {
                      vErrors = [err284];
                    } else {
                      vErrors.push(err284);
                    }
                    errors++;
                  }
                }
                var _valid9 = _errs305 === errors;
                valid35 = valid35 || _valid9;
                if (_valid9) {
                  if (props9 !== true) {
                    props9 = props9 || {};
                    props9["policy.widen.{ruleId}"] = true;
                  }
                }
                if (!valid35) {
                  const err285 = {};
                  if (vErrors === null) {
                    vErrors = [err285];
                  } else {
                    vErrors.push(err285);
                  }
                  errors++;
                } else {
                  errors = _errs244;
                  if (vErrors !== null) {
                    if (_errs244) {
                      vErrors.length = _errs244;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err286 = {};
            if (vErrors === null) {
              vErrors = [err286];
            } else {
              vErrors.push(err286);
            }
            errors++;
          }
        }
        var valid33 = _errs240 === errors;
        if (valid33) {
          const err287 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err287];
          } else {
            vErrors.push(err287);
          }
          errors++;
        } else {
          errors = _errs239;
          if (vErrors !== null) {
            if (_errs239) {
              vErrors.length = _errs239;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid8 = _errs238 === errors;
        valid32 = valid32 || _valid8;
        const _errs307 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err288 = {
              instancePath,
              schemaPath: "#/oneOf/2/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err288];
            } else {
              vErrors.push(err288);
            }
            errors++;
          }
        } else {
          const err289 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err289];
          } else {
            vErrors.push(err289);
          }
          errors++;
        }
        var _valid8 = _errs307 === errors;
        valid32 = valid32 || _valid8;
        if (_valid8) {
          var props10 = {};
          props10.stepUpProof = true;
        }
        if (!valid32) {
          const err290 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err290];
          } else {
            vErrors.push(err290);
          }
          errors++;
        } else {
          errors = _errs237;
          if (vErrors !== null) {
            if (_errs237) {
              vErrors.length = _errs237;
            } else {
              vErrors = null;
            }
          }
        }
        const _errs310 = errors;
        let valid36 = false;
        const _errs311 = errors;
        const _errs312 = errors;
        const _errs313 = errors;
        if (errors === _errs313) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing112;
            if (data.patch === undefined && (missing112 = "patch")) {
              const err291 = {};
              if (vErrors === null) {
                vErrors = [err291];
              } else {
                vErrors.push(err291);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data19 = data.patch;
                if (!(data19 && typeof data19 == "object" && !Array.isArray(data19))) {
                  const err292 = {};
                  if (vErrors === null) {
                    vErrors = [err292];
                  } else {
                    vErrors.push(err292);
                  }
                  errors++;
                }
                const _errs317 = errors;
                let valid39 = false;
                const _errs318 = errors;
                if (errors === _errs318) {
                  if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                    let missing113;
                    if (
                      data19["policy.approval.t2_quorum_allowed"] === undefined &&
                      (missing113 = "policy.approval.t2_quorum_allowed")
                    ) {
                      const err293 = {};
                      if (vErrors === null) {
                        vErrors = [err293];
                      } else {
                        vErrors.push(err293);
                      }
                      errors++;
                    }
                  } else {
                    const err294 = {};
                    if (vErrors === null) {
                      vErrors = [err294];
                    } else {
                      vErrors.push(err294);
                    }
                    errors++;
                  }
                }
                var _valid11 = _errs318 === errors;
                valid39 = valid39 || _valid11;
                if (_valid11) {
                  var props11 = {};
                  props11["policy.approval.t2_quorum_allowed"] = true;
                }
                const _errs320 = errors;
                if (errors === _errs320) {
                  if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                    let missing114;
                    if (data19["project.ship_gate.policy"] === undefined && (missing114 = "project.ship_gate.policy")) {
                      const err295 = {};
                      if (vErrors === null) {
                        vErrors = [err295];
                      } else {
                        vErrors.push(err295);
                      }
                      errors++;
                    }
                  } else {
                    const err296 = {};
                    if (vErrors === null) {
                      vErrors = [err296];
                    } else {
                      vErrors.push(err296);
                    }
                    errors++;
                  }
                }
                var _valid11 = _errs320 === errors;
                valid39 = valid39 || _valid11;
                if (_valid11) {
                  if (props11 !== true) {
                    props11 = props11 || {};
                    props11["project.ship_gate.policy"] = true;
                  }
                }
                const _errs322 = errors;
                if (errors === _errs322) {
                  if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                    let missing115;
                    if (data19["secrets.on_detect"] === undefined && (missing115 = "secrets.on_detect")) {
                      const err297 = {};
                      if (vErrors === null) {
                        vErrors = [err297];
                      } else {
                        vErrors.push(err297);
                      }
                      errors++;
                    }
                  } else {
                    const err298 = {};
                    if (vErrors === null) {
                      vErrors = [err298];
                    } else {
                      vErrors.push(err298);
                    }
                    errors++;
                  }
                }
                var _valid11 = _errs322 === errors;
                valid39 = valid39 || _valid11;
                if (_valid11) {
                  if (props11 !== true) {
                    props11 = props11 || {};
                    props11["secrets.on_detect"] = true;
                  }
                }
                const _errs324 = errors;
                if (errors === _errs324) {
                  if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                    let missing116;
                    if (
                      data19["decide.ship_gate.quorum_voters"] === undefined &&
                      (missing116 = "decide.ship_gate.quorum_voters")
                    ) {
                      const err299 = {};
                      if (vErrors === null) {
                        vErrors = [err299];
                      } else {
                        vErrors.push(err299);
                      }
                      errors++;
                    }
                  } else {
                    const err300 = {};
                    if (vErrors === null) {
                      vErrors = [err300];
                    } else {
                      vErrors.push(err300);
                    }
                    errors++;
                  }
                }
                var _valid11 = _errs324 === errors;
                valid39 = valid39 || _valid11;
                if (_valid11) {
                  if (props11 !== true) {
                    props11 = props11 || {};
                    props11["decide.ship_gate.quorum_voters"] = true;
                  }
                }
                const _errs326 = errors;
                if (errors === _errs326) {
                  if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                    let missing117;
                    if (data19["policy.widen.{ruleId}"] === undefined && (missing117 = "policy.widen.{ruleId}")) {
                      const err301 = {};
                      if (vErrors === null) {
                        vErrors = [err301];
                      } else {
                        vErrors.push(err301);
                      }
                      errors++;
                    }
                  } else {
                    const err302 = {};
                    if (vErrors === null) {
                      vErrors = [err302];
                    } else {
                      vErrors.push(err302);
                    }
                    errors++;
                  }
                }
                var _valid11 = _errs326 === errors;
                valid39 = valid39 || _valid11;
                if (_valid11) {
                  if (props11 !== true) {
                    props11 = props11 || {};
                    props11["policy.widen.{ruleId}"] = true;
                  }
                }
                if (!valid39) {
                  const err303 = {};
                  if (vErrors === null) {
                    vErrors = [err303];
                  } else {
                    vErrors.push(err303);
                  }
                  errors++;
                } else {
                  errors = _errs317;
                  if (vErrors !== null) {
                    if (_errs317) {
                      vErrors.length = _errs317;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err304 = {};
            if (vErrors === null) {
              vErrors = [err304];
            } else {
              vErrors.push(err304);
            }
            errors++;
          }
        }
        var valid37 = _errs313 === errors;
        if (valid37) {
          const err305 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/1/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err305];
          } else {
            vErrors.push(err305);
          }
          errors++;
        } else {
          errors = _errs312;
          if (vErrors !== null) {
            if (_errs312) {
              vErrors.length = _errs312;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid10 = _errs311 === errors;
        valid36 = valid36 || _valid10;
        const _errs328 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.privilegedGrantRef === undefined) {
            const err306 = {
              instancePath,
              schemaPath: "#/oneOf/2/allOf/1/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "privilegedGrantRef" },
              message: "must have required property '" + "privilegedGrantRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err306];
            } else {
              vErrors.push(err306);
            }
            errors++;
          }
        } else {
          const err307 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/1/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err307];
          } else {
            vErrors.push(err307);
          }
          errors++;
        }
        var _valid10 = _errs328 === errors;
        valid36 = valid36 || _valid10;
        if (_valid10) {
          var props12 = {};
          props12.privilegedGrantRef = true;
        }
        if (!valid36) {
          const err308 = {
            instancePath,
            schemaPath: "#/oneOf/2/allOf/1/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err308];
          } else {
            vErrors.push(err308);
          }
          errors++;
        } else {
          errors = _errs310;
          if (vErrors !== null) {
            if (_errs310) {
              vErrors.length = _errs310;
            } else {
              vErrors = null;
            }
          }
        }
        if (props10 !== true && props12 !== undefined) {
          if (props12 === true) {
            props10 = true;
          } else {
            props10 = props10 || {};
            Object.assign(props10, props12);
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err309 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err309];
            } else {
              vErrors.push(err309);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err310 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err310];
            } else {
              vErrors.push(err310);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err311 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err311];
            } else {
              vErrors.push(err311);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err312 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err312];
            } else {
              vErrors.push(err312);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err313 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err313];
            } else {
              vErrors.push(err313);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(
                key2 === "commandId" ||
                key2 === "layer" ||
                key2 === "scopeId" ||
                key2 === "expectedRevision" ||
                key2 === "patch" ||
                key2 === "privilegedGrantRef" ||
                key2 === "stepUpProof"
              )
            ) {
              const err314 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err314];
              } else {
                vErrors.push(err314);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data20 = data.commandId;
            if (typeof data20 === "string") {
              if (!pattern4.test(data20)) {
                const err315 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err315];
                } else {
                  vErrors.push(err315);
                }
                errors++;
              }
            } else {
              const err316 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err316];
              } else {
                vErrors.push(err316);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("project" !== data.layer) {
              const err317 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/2/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "project" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err317];
              } else {
                vErrors.push(err317);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data22 = data.scopeId;
            if (typeof data22 === "string") {
              if (!pattern4.test(data22)) {
                const err318 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err318];
                } else {
                  vErrors.push(err318);
                }
                errors++;
              }
            } else {
              const err319 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err319];
              } else {
                vErrors.push(err319);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data23 = data.expectedRevision;
            if (!(typeof data23 == "number" && !(data23 % 1) && !isNaN(data23) && isFinite(data23))) {
              const err320 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/2/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err320];
              } else {
                vErrors.push(err320);
              }
              errors++;
            }
            if (typeof data23 == "number" && isFinite(data23)) {
              if (data23 > 9007199254740991 || isNaN(data23)) {
                const err321 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/2/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err321];
                } else {
                  vErrors.push(err321);
                }
                errors++;
              }
              if (data23 < 0 || isNaN(data23)) {
                const err322 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/2/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err322];
                } else {
                  vErrors.push(err322);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate27(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data25 = data.privilegedGrantRef;
            if (typeof data25 === "string") {
              if (!pattern4.test(data25)) {
                const err323 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err323];
                } else {
                  vErrors.push(err323);
                }
                errors++;
              }
            } else {
              const err324 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err324];
              } else {
                vErrors.push(err324);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data26 = data.stepUpProof;
            if (typeof data26 === "string") {
              if (!pattern4.test(data26)) {
                const err325 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err325];
                } else {
                  vErrors.push(err325);
                }
                errors++;
              }
            } else {
              const err326 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err326];
              } else {
                vErrors.push(err326);
              }
              errors++;
            }
          }
        } else {
          const err327 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err327];
          } else {
            vErrors.push(err327);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else if (tag0 === "work_type") {
        const _errs350 = errors;
        let valid47 = false;
        const _errs351 = errors;
        const _errs352 = errors;
        const _errs353 = errors;
        if (errors === _errs353) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing118;
            if (data.patch === undefined && (missing118 = "patch")) {
              const err328 = {};
              if (vErrors === null) {
                vErrors = [err328];
              } else {
                vErrors.push(err328);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data27 = data.patch;
                if (!(data27 && typeof data27 == "object" && !Array.isArray(data27))) {
                  const err329 = {};
                  if (vErrors === null) {
                    vErrors = [err329];
                  } else {
                    vErrors.push(err329);
                  }
                  errors++;
                }
                const _errs357 = errors;
                let valid50 = false;
                const _errs358 = errors;
                if (errors === _errs358) {
                  if (data27 && typeof data27 == "object" && !Array.isArray(data27)) {
                    let missing119;
                    if (data27["session.tools"] === undefined && (missing119 = "session.tools")) {
                      const err330 = {};
                      if (vErrors === null) {
                        vErrors = [err330];
                      } else {
                        vErrors.push(err330);
                      }
                      errors++;
                    }
                  } else {
                    const err331 = {};
                    if (vErrors === null) {
                      vErrors = [err331];
                    } else {
                      vErrors.push(err331);
                    }
                    errors++;
                  }
                }
                var _valid13 = _errs358 === errors;
                valid50 = valid50 || _valid13;
                if (_valid13) {
                  var props13 = {};
                  props13["session.tools"] = true;
                }
                const _errs360 = errors;
                if (errors === _errs360) {
                  if (data27 && typeof data27 == "object" && !Array.isArray(data27)) {
                    let missing120;
                    if (data27["policy.hard_deny"] === undefined && (missing120 = "policy.hard_deny")) {
                      const err332 = {};
                      if (vErrors === null) {
                        vErrors = [err332];
                      } else {
                        vErrors.push(err332);
                      }
                      errors++;
                    }
                  } else {
                    const err333 = {};
                    if (vErrors === null) {
                      vErrors = [err333];
                    } else {
                      vErrors.push(err333);
                    }
                    errors++;
                  }
                }
                var _valid13 = _errs360 === errors;
                valid50 = valid50 || _valid13;
                if (_valid13) {
                  if (props13 !== true) {
                    props13 = props13 || {};
                    props13["policy.hard_deny"] = true;
                  }
                }
                if (!valid50) {
                  const err334 = {};
                  if (vErrors === null) {
                    vErrors = [err334];
                  } else {
                    vErrors.push(err334);
                  }
                  errors++;
                } else {
                  errors = _errs357;
                  if (vErrors !== null) {
                    if (_errs357) {
                      vErrors.length = _errs357;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err335 = {};
            if (vErrors === null) {
              vErrors = [err335];
            } else {
              vErrors.push(err335);
            }
            errors++;
          }
        }
        var valid48 = _errs353 === errors;
        if (valid48) {
          const err336 = {
            instancePath,
            schemaPath: "#/oneOf/3/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err336];
          } else {
            vErrors.push(err336);
          }
          errors++;
        } else {
          errors = _errs352;
          if (vErrors !== null) {
            if (_errs352) {
              vErrors.length = _errs352;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid12 = _errs351 === errors;
        valid47 = valid47 || _valid12;
        const _errs362 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err337 = {
              instancePath,
              schemaPath: "#/oneOf/3/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err337];
            } else {
              vErrors.push(err337);
            }
            errors++;
          }
        } else {
          const err338 = {
            instancePath,
            schemaPath: "#/oneOf/3/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err338];
          } else {
            vErrors.push(err338);
          }
          errors++;
        }
        var _valid12 = _errs362 === errors;
        valid47 = valid47 || _valid12;
        if (_valid12) {
          var props14 = {};
          props14.stepUpProof = true;
        }
        if (!valid47) {
          const err339 = {
            instancePath,
            schemaPath: "#/oneOf/3/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err339];
          } else {
            vErrors.push(err339);
          }
          errors++;
        } else {
          errors = _errs350;
          if (vErrors !== null) {
            if (_errs350) {
              vErrors.length = _errs350;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err340 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err340];
            } else {
              vErrors.push(err340);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err341 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err341];
            } else {
              vErrors.push(err341);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err342 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err342];
            } else {
              vErrors.push(err342);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err343 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err343];
            } else {
              vErrors.push(err343);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err344 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err344];
            } else {
              vErrors.push(err344);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "commandId" ||
                key3 === "layer" ||
                key3 === "scopeId" ||
                key3 === "expectedRevision" ||
                key3 === "patch" ||
                key3 === "privilegedGrantRef" ||
                key3 === "stepUpProof"
              )
            ) {
              const err345 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err345];
              } else {
                vErrors.push(err345);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data28 = data.commandId;
            if (typeof data28 === "string") {
              if (!pattern4.test(data28)) {
                const err346 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err346];
                } else {
                  vErrors.push(err346);
                }
                errors++;
              }
            } else {
              const err347 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err347];
              } else {
                vErrors.push(err347);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("work_type" !== data.layer) {
              const err348 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/3/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "work_type" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err348];
              } else {
                vErrors.push(err348);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data30 = data.scopeId;
            if (typeof data30 === "string") {
              if (!pattern4.test(data30)) {
                const err349 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err349];
                } else {
                  vErrors.push(err349);
                }
                errors++;
              }
            } else {
              const err350 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err350];
              } else {
                vErrors.push(err350);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data31 = data.expectedRevision;
            if (!(typeof data31 == "number" && !(data31 % 1) && !isNaN(data31) && isFinite(data31))) {
              const err351 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/3/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err351];
              } else {
                vErrors.push(err351);
              }
              errors++;
            }
            if (typeof data31 == "number" && isFinite(data31)) {
              if (data31 > 9007199254740991 || isNaN(data31)) {
                const err352 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/3/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err352];
                } else {
                  vErrors.push(err352);
                }
                errors++;
              }
              if (data31 < 0 || isNaN(data31)) {
                const err353 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/3/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err353];
                } else {
                  vErrors.push(err353);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate37(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data33 = data.privilegedGrantRef;
            if (typeof data33 === "string") {
              if (!pattern4.test(data33)) {
                const err354 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err354];
                } else {
                  vErrors.push(err354);
                }
                errors++;
              }
            } else {
              const err355 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err355];
              } else {
                vErrors.push(err355);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data34 = data.stepUpProof;
            if (typeof data34 === "string") {
              if (!pattern4.test(data34)) {
                const err356 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err356];
                } else {
                  vErrors.push(err356);
                }
                errors++;
              }
            } else {
              const err357 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err357];
              } else {
                vErrors.push(err357);
              }
              errors++;
            }
          }
        } else {
          const err358 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err358];
          } else {
            vErrors.push(err358);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else if (tag0 === "role") {
        const _errs384 = errors;
        let valid58 = false;
        const _errs385 = errors;
        const _errs386 = errors;
        const _errs387 = errors;
        if (errors === _errs387) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing121;
            if (data.patch === undefined && (missing121 = "patch")) {
              const err359 = {};
              if (vErrors === null) {
                vErrors = [err359];
              } else {
                vErrors.push(err359);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data35 = data.patch;
                if (!(data35 && typeof data35 == "object" && !Array.isArray(data35))) {
                  const err360 = {};
                  if (vErrors === null) {
                    vErrors = [err360];
                  } else {
                    vErrors.push(err360);
                  }
                  errors++;
                }
                const _errs391 = errors;
                let valid61 = false;
                const _errs392 = errors;
                if (errors === _errs392) {
                  if (data35 && typeof data35 == "object" && !Array.isArray(data35)) {
                    let missing122;
                    if (data35["session.tools"] === undefined && (missing122 = "session.tools")) {
                      const err361 = {};
                      if (vErrors === null) {
                        vErrors = [err361];
                      } else {
                        vErrors.push(err361);
                      }
                      errors++;
                    }
                  } else {
                    const err362 = {};
                    if (vErrors === null) {
                      vErrors = [err362];
                    } else {
                      vErrors.push(err362);
                    }
                    errors++;
                  }
                }
                var _valid15 = _errs392 === errors;
                valid61 = valid61 || _valid15;
                if (_valid15) {
                  var props15 = {};
                  props15["session.tools"] = true;
                }
                const _errs394 = errors;
                if (errors === _errs394) {
                  if (data35 && typeof data35 == "object" && !Array.isArray(data35)) {
                    let missing123;
                    if (data35["policy.hard_deny"] === undefined && (missing123 = "policy.hard_deny")) {
                      const err363 = {};
                      if (vErrors === null) {
                        vErrors = [err363];
                      } else {
                        vErrors.push(err363);
                      }
                      errors++;
                    }
                  } else {
                    const err364 = {};
                    if (vErrors === null) {
                      vErrors = [err364];
                    } else {
                      vErrors.push(err364);
                    }
                    errors++;
                  }
                }
                var _valid15 = _errs394 === errors;
                valid61 = valid61 || _valid15;
                if (_valid15) {
                  if (props15 !== true) {
                    props15 = props15 || {};
                    props15["policy.hard_deny"] = true;
                  }
                }
                if (!valid61) {
                  const err365 = {};
                  if (vErrors === null) {
                    vErrors = [err365];
                  } else {
                    vErrors.push(err365);
                  }
                  errors++;
                } else {
                  errors = _errs391;
                  if (vErrors !== null) {
                    if (_errs391) {
                      vErrors.length = _errs391;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err366 = {};
            if (vErrors === null) {
              vErrors = [err366];
            } else {
              vErrors.push(err366);
            }
            errors++;
          }
        }
        var valid59 = _errs387 === errors;
        if (valid59) {
          const err367 = {
            instancePath,
            schemaPath: "#/oneOf/4/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err367];
          } else {
            vErrors.push(err367);
          }
          errors++;
        } else {
          errors = _errs386;
          if (vErrors !== null) {
            if (_errs386) {
              vErrors.length = _errs386;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid14 = _errs385 === errors;
        valid58 = valid58 || _valid14;
        const _errs396 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err368 = {
              instancePath,
              schemaPath: "#/oneOf/4/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err368];
            } else {
              vErrors.push(err368);
            }
            errors++;
          }
        } else {
          const err369 = {
            instancePath,
            schemaPath: "#/oneOf/4/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err369];
          } else {
            vErrors.push(err369);
          }
          errors++;
        }
        var _valid14 = _errs396 === errors;
        valid58 = valid58 || _valid14;
        if (_valid14) {
          var props16 = {};
          props16.stepUpProof = true;
        }
        if (!valid58) {
          const err370 = {
            instancePath,
            schemaPath: "#/oneOf/4/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err370];
          } else {
            vErrors.push(err370);
          }
          errors++;
        } else {
          errors = _errs384;
          if (vErrors !== null) {
            if (_errs384) {
              vErrors.length = _errs384;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err371 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err371];
            } else {
              vErrors.push(err371);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err372 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err372];
            } else {
              vErrors.push(err372);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err373 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err373];
            } else {
              vErrors.push(err373);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err374 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err374];
            } else {
              vErrors.push(err374);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err375 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err375];
            } else {
              vErrors.push(err375);
            }
            errors++;
          }
          for (const key4 in data) {
            if (
              !(
                key4 === "commandId" ||
                key4 === "layer" ||
                key4 === "scopeId" ||
                key4 === "expectedRevision" ||
                key4 === "patch" ||
                key4 === "privilegedGrantRef" ||
                key4 === "stepUpProof"
              )
            ) {
              const err376 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err376];
              } else {
                vErrors.push(err376);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data36 = data.commandId;
            if (typeof data36 === "string") {
              if (!pattern4.test(data36)) {
                const err377 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err377];
                } else {
                  vErrors.push(err377);
                }
                errors++;
              }
            } else {
              const err378 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err378];
              } else {
                vErrors.push(err378);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("role" !== data.layer) {
              const err379 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/4/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "role" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err379];
              } else {
                vErrors.push(err379);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data38 = data.scopeId;
            if (typeof data38 === "string") {
              if (!pattern4.test(data38)) {
                const err380 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err380];
                } else {
                  vErrors.push(err380);
                }
                errors++;
              }
            } else {
              const err381 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err381];
              } else {
                vErrors.push(err381);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data39 = data.expectedRevision;
            if (!(typeof data39 == "number" && !(data39 % 1) && !isNaN(data39) && isFinite(data39))) {
              const err382 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/4/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err382];
              } else {
                vErrors.push(err382);
              }
              errors++;
            }
            if (typeof data39 == "number" && isFinite(data39)) {
              if (data39 > 9007199254740991 || isNaN(data39)) {
                const err383 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/4/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err383];
                } else {
                  vErrors.push(err383);
                }
                errors++;
              }
              if (data39 < 0 || isNaN(data39)) {
                const err384 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/4/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err384];
                } else {
                  vErrors.push(err384);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate29(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data41 = data.privilegedGrantRef;
            if (typeof data41 === "string") {
              if (!pattern4.test(data41)) {
                const err385 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err385];
                } else {
                  vErrors.push(err385);
                }
                errors++;
              }
            } else {
              const err386 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err386];
              } else {
                vErrors.push(err386);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data42 = data.stepUpProof;
            if (typeof data42 === "string") {
              if (!pattern4.test(data42)) {
                const err387 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err387];
                } else {
                  vErrors.push(err387);
                }
                errors++;
              }
            } else {
              const err388 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err388];
              } else {
                vErrors.push(err388);
              }
              errors++;
            }
          }
        } else {
          const err389 = {
            instancePath,
            schemaPath: "#/oneOf/4/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err389];
          } else {
            vErrors.push(err389);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else if (tag0 === "stage") {
        const _errs418 = errors;
        let valid69 = false;
        const _errs419 = errors;
        const _errs420 = errors;
        const _errs421 = errors;
        if (errors === _errs421) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing124;
            if (data.patch === undefined && (missing124 = "patch")) {
              const err390 = {};
              if (vErrors === null) {
                vErrors = [err390];
              } else {
                vErrors.push(err390);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data43 = data.patch;
                if (!(data43 && typeof data43 == "object" && !Array.isArray(data43))) {
                  const err391 = {};
                  if (vErrors === null) {
                    vErrors = [err391];
                  } else {
                    vErrors.push(err391);
                  }
                  errors++;
                }
                const _errs425 = errors;
                let valid72 = false;
                const _errs426 = errors;
                if (errors === _errs426) {
                  if (data43 && typeof data43 == "object" && !Array.isArray(data43)) {
                    let missing125;
                    if (data43["session.tools"] === undefined && (missing125 = "session.tools")) {
                      const err392 = {};
                      if (vErrors === null) {
                        vErrors = [err392];
                      } else {
                        vErrors.push(err392);
                      }
                      errors++;
                    }
                  } else {
                    const err393 = {};
                    if (vErrors === null) {
                      vErrors = [err393];
                    } else {
                      vErrors.push(err393);
                    }
                    errors++;
                  }
                }
                var _valid17 = _errs426 === errors;
                valid72 = valid72 || _valid17;
                if (_valid17) {
                  var props17 = {};
                  props17["session.tools"] = true;
                }
                const _errs428 = errors;
                if (errors === _errs428) {
                  if (data43 && typeof data43 == "object" && !Array.isArray(data43)) {
                    let missing126;
                    if (data43["policy.hard_deny"] === undefined && (missing126 = "policy.hard_deny")) {
                      const err394 = {};
                      if (vErrors === null) {
                        vErrors = [err394];
                      } else {
                        vErrors.push(err394);
                      }
                      errors++;
                    }
                  } else {
                    const err395 = {};
                    if (vErrors === null) {
                      vErrors = [err395];
                    } else {
                      vErrors.push(err395);
                    }
                    errors++;
                  }
                }
                var _valid17 = _errs428 === errors;
                valid72 = valid72 || _valid17;
                if (_valid17) {
                  if (props17 !== true) {
                    props17 = props17 || {};
                    props17["policy.hard_deny"] = true;
                  }
                }
                if (!valid72) {
                  const err396 = {};
                  if (vErrors === null) {
                    vErrors = [err396];
                  } else {
                    vErrors.push(err396);
                  }
                  errors++;
                } else {
                  errors = _errs425;
                  if (vErrors !== null) {
                    if (_errs425) {
                      vErrors.length = _errs425;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err397 = {};
            if (vErrors === null) {
              vErrors = [err397];
            } else {
              vErrors.push(err397);
            }
            errors++;
          }
        }
        var valid70 = _errs421 === errors;
        if (valid70) {
          const err398 = {
            instancePath,
            schemaPath: "#/oneOf/5/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err398];
          } else {
            vErrors.push(err398);
          }
          errors++;
        } else {
          errors = _errs420;
          if (vErrors !== null) {
            if (_errs420) {
              vErrors.length = _errs420;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid16 = _errs419 === errors;
        valid69 = valid69 || _valid16;
        const _errs430 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err399 = {
              instancePath,
              schemaPath: "#/oneOf/5/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err399];
            } else {
              vErrors.push(err399);
            }
            errors++;
          }
        } else {
          const err400 = {
            instancePath,
            schemaPath: "#/oneOf/5/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err400];
          } else {
            vErrors.push(err400);
          }
          errors++;
        }
        var _valid16 = _errs430 === errors;
        valid69 = valid69 || _valid16;
        if (_valid16) {
          var props18 = {};
          props18.stepUpProof = true;
        }
        if (!valid69) {
          const err401 = {
            instancePath,
            schemaPath: "#/oneOf/5/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err401];
          } else {
            vErrors.push(err401);
          }
          errors++;
        } else {
          errors = _errs418;
          if (vErrors !== null) {
            if (_errs418) {
              vErrors.length = _errs418;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err402 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err402];
            } else {
              vErrors.push(err402);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err403 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err403];
            } else {
              vErrors.push(err403);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err404 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err404];
            } else {
              vErrors.push(err404);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err405 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err405];
            } else {
              vErrors.push(err405);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err406 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err406];
            } else {
              vErrors.push(err406);
            }
            errors++;
          }
          for (const key5 in data) {
            if (
              !(
                key5 === "commandId" ||
                key5 === "layer" ||
                key5 === "scopeId" ||
                key5 === "expectedRevision" ||
                key5 === "patch" ||
                key5 === "privilegedGrantRef" ||
                key5 === "stepUpProof"
              )
            ) {
              const err407 = {
                instancePath,
                schemaPath: "#/oneOf/5/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err407];
              } else {
                vErrors.push(err407);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data44 = data.commandId;
            if (typeof data44 === "string") {
              if (!pattern4.test(data44)) {
                const err408 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err408];
                } else {
                  vErrors.push(err408);
                }
                errors++;
              }
            } else {
              const err409 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err409];
              } else {
                vErrors.push(err409);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("stage" !== data.layer) {
              const err410 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/5/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "stage" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err410];
              } else {
                vErrors.push(err410);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data46 = data.scopeId;
            if (typeof data46 === "string") {
              if (!pattern4.test(data46)) {
                const err411 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err411];
                } else {
                  vErrors.push(err411);
                }
                errors++;
              }
            } else {
              const err412 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err412];
              } else {
                vErrors.push(err412);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data47 = data.expectedRevision;
            if (!(typeof data47 == "number" && !(data47 % 1) && !isNaN(data47) && isFinite(data47))) {
              const err413 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/5/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err413];
              } else {
                vErrors.push(err413);
              }
              errors++;
            }
            if (typeof data47 == "number" && isFinite(data47)) {
              if (data47 > 9007199254740991 || isNaN(data47)) {
                const err414 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/5/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err414];
                } else {
                  vErrors.push(err414);
                }
                errors++;
              }
              if (data47 < 0 || isNaN(data47)) {
                const err415 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/5/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err415];
                } else {
                  vErrors.push(err415);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate33(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data49 = data.privilegedGrantRef;
            if (typeof data49 === "string") {
              if (!pattern4.test(data49)) {
                const err416 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err416];
                } else {
                  vErrors.push(err416);
                }
                errors++;
              }
            } else {
              const err417 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err417];
              } else {
                vErrors.push(err417);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data50 = data.stepUpProof;
            if (typeof data50 === "string") {
              if (!pattern4.test(data50)) {
                const err418 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err418];
                } else {
                  vErrors.push(err418);
                }
                errors++;
              }
            } else {
              const err419 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err419];
              } else {
                vErrors.push(err419);
              }
              errors++;
            }
          }
        } else {
          const err420 = {
            instancePath,
            schemaPath: "#/oneOf/5/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err420];
          } else {
            vErrors.push(err420);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else if (tag0 === "session") {
        const _errs452 = errors;
        let valid80 = false;
        const _errs453 = errors;
        const _errs454 = errors;
        const _errs455 = errors;
        if (errors === _errs455) {
          if (data && typeof data == "object" && !Array.isArray(data)) {
            let missing127;
            if (data.patch === undefined && (missing127 = "patch")) {
              const err421 = {};
              if (vErrors === null) {
                vErrors = [err421];
              } else {
                vErrors.push(err421);
              }
              errors++;
            } else {
              if (data.patch !== undefined) {
                let data51 = data.patch;
                if (!(data51 && typeof data51 == "object" && !Array.isArray(data51))) {
                  const err422 = {};
                  if (vErrors === null) {
                    vErrors = [err422];
                  } else {
                    vErrors.push(err422);
                  }
                  errors++;
                }
                const _errs459 = errors;
                let valid83 = false;
                const _errs460 = errors;
                if (errors === _errs460) {
                  if (data51 && typeof data51 == "object" && !Array.isArray(data51)) {
                    let missing128;
                    if (data51["policy.hard_deny"] === undefined && (missing128 = "policy.hard_deny")) {
                      const err423 = {};
                      if (vErrors === null) {
                        vErrors = [err423];
                      } else {
                        vErrors.push(err423);
                      }
                      errors++;
                    }
                  } else {
                    const err424 = {};
                    if (vErrors === null) {
                      vErrors = [err424];
                    } else {
                      vErrors.push(err424);
                    }
                    errors++;
                  }
                }
                var _valid19 = _errs460 === errors;
                valid83 = valid83 || _valid19;
                if (_valid19) {
                  var props19 = {};
                  props19["policy.hard_deny"] = true;
                }
                if (!valid83) {
                  const err425 = {};
                  if (vErrors === null) {
                    vErrors = [err425];
                  } else {
                    vErrors.push(err425);
                  }
                  errors++;
                } else {
                  errors = _errs459;
                  if (vErrors !== null) {
                    if (_errs459) {
                      vErrors.length = _errs459;
                    } else {
                      vErrors = null;
                    }
                  }
                }
              }
            }
          } else {
            const err426 = {};
            if (vErrors === null) {
              vErrors = [err426];
            } else {
              vErrors.push(err426);
            }
            errors++;
          }
        }
        var valid81 = _errs455 === errors;
        if (valid81) {
          const err427 = {
            instancePath,
            schemaPath: "#/oneOf/6/allOf/0/anyOf/0/not",
            keyword: "not",
            params: {},
            message: "must NOT be valid",
          };
          if (vErrors === null) {
            vErrors = [err427];
          } else {
            vErrors.push(err427);
          }
          errors++;
        } else {
          errors = _errs454;
          if (vErrors !== null) {
            if (_errs454) {
              vErrors.length = _errs454;
            } else {
              vErrors = null;
            }
          }
        }
        var _valid18 = _errs453 === errors;
        valid80 = valid80 || _valid18;
        const _errs462 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.stepUpProof === undefined) {
            const err428 = {
              instancePath,
              schemaPath: "#/oneOf/6/allOf/0/anyOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err428];
            } else {
              vErrors.push(err428);
            }
            errors++;
          }
        } else {
          const err429 = {
            instancePath,
            schemaPath: "#/oneOf/6/allOf/0/anyOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err429];
          } else {
            vErrors.push(err429);
          }
          errors++;
        }
        var _valid18 = _errs462 === errors;
        valid80 = valid80 || _valid18;
        if (_valid18) {
          var props20 = {};
          props20.stepUpProof = true;
        }
        if (!valid80) {
          const err430 = {
            instancePath,
            schemaPath: "#/oneOf/6/allOf/0/anyOf",
            keyword: "anyOf",
            params: {},
            message: "must match a schema in anyOf",
          };
          if (vErrors === null) {
            vErrors = [err430];
          } else {
            vErrors.push(err430);
          }
          errors++;
        } else {
          errors = _errs452;
          if (vErrors !== null) {
            if (_errs452) {
              vErrors.length = _errs452;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.commandId === undefined) {
            const err431 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err431];
            } else {
              vErrors.push(err431);
            }
            errors++;
          }
          if (data.layer === undefined) {
            const err432 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "layer" },
              message: "must have required property '" + "layer" + "'",
            };
            if (vErrors === null) {
              vErrors = [err432];
            } else {
              vErrors.push(err432);
            }
            errors++;
          }
          if (data.scopeId === undefined) {
            const err433 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "scopeId" },
              message: "must have required property '" + "scopeId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err433];
            } else {
              vErrors.push(err433);
            }
            errors++;
          }
          if (data.expectedRevision === undefined) {
            const err434 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "expectedRevision" },
              message: "must have required property '" + "expectedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err434];
            } else {
              vErrors.push(err434);
            }
            errors++;
          }
          if (data.patch === undefined) {
            const err435 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "patch" },
              message: "must have required property '" + "patch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err435];
            } else {
              vErrors.push(err435);
            }
            errors++;
          }
          for (const key6 in data) {
            if (
              !(
                key6 === "commandId" ||
                key6 === "layer" ||
                key6 === "scopeId" ||
                key6 === "expectedRevision" ||
                key6 === "patch" ||
                key6 === "privilegedGrantRef" ||
                key6 === "stepUpProof"
              )
            ) {
              const err436 = {
                instancePath,
                schemaPath: "#/oneOf/6/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key6 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err436];
              } else {
                vErrors.push(err436);
              }
              errors++;
            }
          }
          if (data.commandId !== undefined) {
            let data52 = data.commandId;
            if (typeof data52 === "string") {
              if (!pattern4.test(data52)) {
                const err437 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err437];
                } else {
                  vErrors.push(err437);
                }
                errors++;
              }
            } else {
              const err438 = {
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err438];
              } else {
                vErrors.push(err438);
              }
              errors++;
            }
          }
          if (data.layer !== undefined) {
            if ("session" !== data.layer) {
              const err439 = {
                instancePath: instancePath + "/layer",
                schemaPath: "#/oneOf/6/properties/layer/const",
                keyword: "const",
                params: { allowedValue: "session" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err439];
              } else {
                vErrors.push(err439);
              }
              errors++;
            }
          }
          if (data.scopeId !== undefined) {
            let data54 = data.scopeId;
            if (typeof data54 === "string") {
              if (!pattern4.test(data54)) {
                const err440 = {
                  instancePath: instancePath + "/scopeId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err440];
                } else {
                  vErrors.push(err440);
                }
                errors++;
              }
            } else {
              const err441 = {
                instancePath: instancePath + "/scopeId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err441];
              } else {
                vErrors.push(err441);
              }
              errors++;
            }
          }
          if (data.expectedRevision !== undefined) {
            let data55 = data.expectedRevision;
            if (!(typeof data55 == "number" && !(data55 % 1) && !isNaN(data55) && isFinite(data55))) {
              const err442 = {
                instancePath: instancePath + "/expectedRevision",
                schemaPath: "#/oneOf/6/properties/expectedRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err442];
              } else {
                vErrors.push(err442);
              }
              errors++;
            }
            if (typeof data55 == "number" && isFinite(data55)) {
              if (data55 > 9007199254740991 || isNaN(data55)) {
                const err443 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/6/properties/expectedRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err443];
                } else {
                  vErrors.push(err443);
                }
                errors++;
              }
              if (data55 < 0 || isNaN(data55)) {
                const err444 = {
                  instancePath: instancePath + "/expectedRevision",
                  schemaPath: "#/oneOf/6/properties/expectedRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err444];
                } else {
                  vErrors.push(err444);
                }
                errors++;
              }
            }
          }
          if (data.patch !== undefined) {
            if (
              !validate31(data.patch, {
                instancePath: instancePath + "/patch",
                parentData: data,
                parentDataProperty: "patch",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate31.errors : vErrors.concat(validate31.errors);
              errors = vErrors.length;
            }
          }
          if (data.privilegedGrantRef !== undefined) {
            let data57 = data.privilegedGrantRef;
            if (typeof data57 === "string") {
              if (!pattern4.test(data57)) {
                const err445 = {
                  instancePath: instancePath + "/privilegedGrantRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err445];
                } else {
                  vErrors.push(err445);
                }
                errors++;
              }
            } else {
              const err446 = {
                instancePath: instancePath + "/privilegedGrantRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err446];
              } else {
                vErrors.push(err446);
              }
              errors++;
            }
          }
          if (data.stepUpProof !== undefined) {
            let data58 = data.stepUpProof;
            if (typeof data58 === "string") {
              if (!pattern4.test(data58)) {
                const err447 = {
                  instancePath: instancePath + "/stepUpProof",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err447];
                } else {
                  vErrors.push(err447);
                }
                errors++;
              }
            } else {
              const err448 = {
                instancePath: instancePath + "/stepUpProof",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err448];
              } else {
                vErrors.push(err448);
              }
              errors++;
            }
          }
        } else {
          const err449 = {
            instancePath,
            schemaPath: "#/oneOf/6/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err449];
          } else {
            vErrors.push(err449);
          }
          errors++;
        }
        if (props4 !== true) {
          props4 = true;
        }
      } else {
        const err450 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "layer", tagValue: tag0 },
          message: 'value of tag "layer" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err450];
        } else {
          vErrors.push(err450);
        }
        errors++;
      }
    } else {
      const err451 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "layer", tagValue: tag0 },
        message: 'tag "layer" must be string',
      };
      if (vErrors === null) {
        vErrors = [err451];
      } else {
        vErrors.push(err451);
      }
      errors++;
    }
  } else {
    const err452 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err452];
    } else {
      vErrors.push(err452);
    }
    errors++;
  }
  validate39.errors = vErrors;
  evaluated0.props = props4;
  return errors === 0;
}
validate39.evaluated = { dynamicProps: true, dynamicItems: false };
