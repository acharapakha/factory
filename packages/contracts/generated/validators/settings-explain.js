import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "../../src/formats.ts";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateEffectiveSettings = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:EffectiveSettings:1",
  title: "EffectiveSettings",
  description: "One effective setting, its contributing layers, and readiness to use it.",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["key", "value", "provenance", "contributors", "revision", "policyVersion", "conflicts", "readiness"],
  properties: {
    key: { $ref: "urn:factory:settings:SettingsKey:1" },
    member: { type: "string" },
    value: true,
    provenance: { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    contributors: { type: "array", items: { $ref: "urn:factory:settings:SettingsKeyProvenance:1" } },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    policyVersion: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    pendingApplyPoint: { $ref: "urn:factory:settings:SettingsApplyPoint:1" },
    conflicts: { type: "array", items: { const: "invalid_override" }, uniqueItems: true, "x-factory-set": true },
    readiness: {
      type: "object",
      additionalProperties: false,
      required: ["status", "codes"],
      properties: {
        status: { type: "string", enum: ["ready", "blocked", "degraded"] },
        codes: {
          type: "array",
          items: {
            type: "string",
            enum: [
              "missing_binding",
              "unverified_binding",
              "invalid_override",
              "missing_profile",
              "auto_ship_unavailable",
              "expired_widen",
            ],
          },
          uniqueItems: true,
          "x-factory-set": true,
        },
      },
    },
  },
  discriminator: { propertyName: "key" },
  oneOf: [
    {
      properties: {
        key: { const: "project.skills.follow" },
        member: false,
        value: { type: "string", enum: ["promoted", "pinned"] },
      },
    },
    {
      properties: {
        key: { const: "project.skills.source" },
        member: false,
        value: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      properties: {
        key: { const: "runtime.resolve_at" },
        member: false,
        value: { type: "string", enum: ["stage", "session"] },
      },
    },
    {
      properties: { key: { const: "project.work_types.{id}.pack_version" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "string", pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "string", pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
          },
        },
      ],
    },
    {
      properties: { key: { const: "pack.work_type.{id}.migrate_in_flight" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "string", enum: ["never", "eligible_boundary"] },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "string", enum: ["never", "eligible_boundary"] },
          },
        },
      ],
    },
    {
      properties: { key: { const: "promotion.strategy.{kind}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "string", enum: ["all_at_once", "canary"] },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "string", enum: ["all_at_once", "canary"] },
          },
        },
      ],
    },
    {
      properties: {
        key: { const: "machine.release.channel" },
        member: false,
        value: { type: "string", enum: ["stable", "candidate"] },
      },
    },
    { properties: { key: { const: "project.release.allow_canary" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "user.release.canary_scope" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["work_types", "share", "soak_runs", "reversible_only"],
          properties: {
            work_types: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
            share: { type: "number", minimum: 0, maximum: 1 },
            soak_runs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            reversible_only: { type: "boolean" },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "user.release.promote_after" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["exposed_items", "max_failures", "required_capabilities_exercised"],
          properties: {
            exposed_items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            max_failures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            required_capabilities_exercised: { type: "boolean" },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "user.release.rollback_on" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["same_signature_occurrences"],
          properties: { same_signature_occurrences: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
        },
      },
    },
    { properties: { key: { const: "user.release.auto_rollback" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "user.release.max_live_builds" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 2 },
      },
    },
    {
      properties: {
        key: { const: "user.evals.schedule" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["nightly", "on_candidate_change"],
          properties: { nightly: { type: "boolean" }, on_candidate_change: { type: "boolean" } },
        },
      },
    },
    {
      properties: {
        key: { const: "providers.cli_update_cadence" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "contracts.supported_majors" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "machine.parallelism.max_sessions" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "machine.parallelism.provider.claude" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "machine.parallelism.provider.codex" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "machine.parallelism.provider.agy" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "machine.concurrency.communicator_reserve" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "user.parallelism.global_max" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "project.parallelism.max_sessions" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "project.parallelism.per_item" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "leases.max_wait_hold" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "items.max_lineage_depth" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: { key: { const: "work_type.{id}.loop_caps.{edge}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "integer", minimum: 1, maximum: 9007199254740991 },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          },
        },
      ],
    },
    {
      properties: {
        key: { const: "limits.max_transitions" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "poc.box_action" },
        member: false,
        value: { type: "string", enum: ["checkin", "stop", "warn"] },
      },
    },
    { properties: { key: { const: "poc.time_box" }, member: false, value: { $ref: "urn:factory:common:Duration:1" } } },
    {
      properties: {
        key: { const: "bug.needs_info.auto_close_after" },
        member: false,
        value: { type: "string", pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
      },
    },
    { properties: { key: { const: "intake.self_improvement.enabled" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "project.intake.untrusted_comments" },
        member: false,
        value: { type: "string", enum: ["quote_as_data", "ignore"] },
      },
    },
    {
      properties: {
        key: { const: "project.missing_credential.route" },
        member: false,
        value: { type: "string", enum: ["human_step", "request_credential"] },
      },
    },
    {
      properties: {
        key: { const: "project.release.on_partial" },
        member: false,
        value: { type: "string", enum: ["complete_forward", "compensate"] },
      },
    },
    { properties: { key: { const: "project.incident.auto_rollback" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "run.turns_per_history" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "run.idle_sandbox_ttl" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "run.max_recoveries" },
        member: false,
        value: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "run.on_backbone_unavailable" },
        member: false,
        value: { type: "string", enum: ["continue_turn", "pause_turn"] },
      },
    },
    {
      properties: {
        key: { const: "item.history_soft_limit" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "pack.runs.resume_policy" },
        member: false,
        value: { type: "string", enum: ["resume_same_session", "fresh_from_ledger"] },
      },
    },
    {
      properties: {
        key: { const: "channel.delivery" },
        member: false,
        value: { type: "string", enum: ["turn_boundary"] },
      },
    },
    {
      properties: {
        key: { const: "redirect_on_dead_addressee" },
        member: false,
        value: { type: "string", enum: ["role", "hold", "bounce"] },
      },
    },
    {
      properties: {
        key: { const: "channel.ask_deadline" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "channel.spawn_on_ask" },
        member: false,
        value: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    {
      properties: {
        key: { const: "project.channel.steer_from_roles" },
        member: false,
        value: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    {
      properties: {
        key: { const: "project.steer.verify" },
        member: false,
        value: { type: "string", enum: ["off", "on"] },
      },
    },
    {
      properties: {
        key: { const: "project.steer.on_violation" },
        member: false,
        value: { type: "string", enum: ["pause_and_ask", "urgent_stop"] },
      },
    },
    {
      properties: {
        key: { const: "user.attach.default_mode" },
        member: false,
        value: { type: "string", enum: ["read_only", "interactive"] },
      },
    },
    { properties: { key: { const: "project.attach.interactive_allowed" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "machine.attach.transport" },
        member: false,
        value: { type: "string", enum: ["local", "ssh_tailscale"] },
      },
    },
    {
      properties: {
        key: { const: "user.communication.steer_confirm" },
        member: false,
        value: { type: "string", enum: ["always", "if_ambiguous"] },
      },
    },
    {
      properties: {
        key: { const: "communicator.live_checkin" },
        member: false,
        value: { type: "string", enum: ["on", "off"] },
      },
    },
    {
      properties: {
        key: { const: "spend.warn_thresholds" },
        member: false,
        value: { type: "array", items: { type: "number", minimum: 0 } },
      },
    },
    {
      properties: {
        key: { const: "spend.hard_cap" },
        member: false,
        value: {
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
      },
    },
    {
      properties: {
        key: { const: "session.skills" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "session.tools" },
        member: false,
        value: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        },
      },
    },
    {
      properties: {
        key: { const: "check_in.triggers" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["every_turns", "every_minutes", "same_failure_repeats", "spend_fraction"],
          properties: {
            every_turns: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            every_minutes: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            same_failure_repeats: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            spend_fraction: { type: "number", minimum: 0 },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "human_step.remind_schedule" },
        member: false,
        value: { $ref: "urn:factory:human-desk:RemindSchedule:1" },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.claude.cli_version" },
        member: false,
        value: { type: "string", pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.codex.cli_version" },
        member: false,
        value: { type: "string", pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.agy.cli_version" },
        member: false,
        value: { type: "string", pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.claude.self_test" },
        member: false,
        value: { type: "string", enum: ["on_start", "on_version_change"] },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.codex.self_test" },
        member: false,
        value: { type: "string", enum: ["on_start", "on_version_change"] },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.agy.self_test" },
        member: false,
        value: { type: "string", enum: ["on_start", "on_version_change"] },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.claude" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["adapter", "image"],
          properties: {
            adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            image: { type: "string", minLength: 1 },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.codex" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["adapter", "image"],
          properties: {
            adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            image: { type: "string", minLength: 1 },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "machine.providers.agy" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["adapter", "image"],
          properties: {
            adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            image: { type: "string", minLength: 1 },
          },
        },
      },
    },
    {
      properties: {
        key: { const: "machine.capabilities" },
        member: false,
        value: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    {
      properties: { key: { const: "user.model_profiles.{id}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  {
                    type: "object",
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
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: {
              type: "object",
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
        },
      ],
    },
    {
      properties: { key: { const: "project.bindings.{role}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  {
                    type: "object",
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
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: {
              type: "object",
              additionalProperties: false,
              required: ["chain"],
              properties: {
                chain: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
                distinct_provider_from: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
              },
            },
          },
        },
      ],
    },
    {
      properties: {
        key: { const: "project.bindings.removal_mode" },
        member: false,
        value: { type: "string", enum: ["drain", "stop_now"] },
      },
    },
    {
      properties: {
        key: { const: "failover.wait_under" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "failover.on_exhausted" },
        member: false,
        value: { type: "string", enum: ["wait", "ask"] },
      },
    },
    {
      properties: {
        key: { const: "project.placement" },
        member: false,
        value: {
          type: "object",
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
      },
    },
    {
      properties: {
        key: { const: "policy.preset" },
        member: false,
        value: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
      },
    },
    {
      properties: {
        key: { const: "policy.hard_deny" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "policy.protected_paths" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { type: "string", minLength: 1 } },
      },
    },
    {
      properties: {
        key: { const: "policy.approval.action_ttl" },
        member: false,
        value: {
          type: "object",
          additionalProperties: false,
          required: ["t2", "t3"],
          properties: { t2: { $ref: "urn:factory:common:Duration:1" }, t3: { $ref: "urn:factory:common:Duration:1" } },
        },
      },
    },
    {
      properties: {
        key: { const: "policy.cache_max_age" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    { properties: { key: { const: "policy.approval.t2_quorum_allowed" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "approvals.approver" },
        member: false,
        value: { type: "string", enum: ["owner", "delegated_role"] },
      },
    },
    {
      properties: {
        key: { const: "approvals.structured_facts_model" },
        member: false,
        value: { type: "string", enum: ["off", "local"] },
      },
    },
    {
      properties: {
        key: { const: "project.ship_gate.policy" },
        member: false,
        value: { type: "string", enum: ["always_ask", "two_way_auto"] },
      },
    },
    {
      properties: {
        key: { const: "project.boundary" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "project.trust.sources" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "taint.pinned_dependencies" },
        member: false,
        value: { type: "string", enum: ["untrusted", "trusted"] },
      },
    },
    {
      properties: {
        key: { const: "ci.tainted_mode" },
        member: false,
        value: { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
      },
    },
    {
      properties: {
        key: { const: "project.ci.runners" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "research.sensitive_web" },
        member: false,
        value: { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
      },
    },
    {
      properties: {
        key: { const: "research.release.max_bytes" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "research.trusted_origins" },
        member: false,
        value: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
        },
      },
    },
    {
      properties: {
        key: { const: "policy.research.mode" },
        member: false,
        value: { type: "string", enum: ["code_only", "code_first", "web_only"] },
      },
    },
    {
      properties: {
        key: { const: "secrets.on_detect" },
        member: false,
        value: { type: "string", enum: ["quarantine"] },
      },
    },
    {
      properties: {
        key: { const: "project.knowledge.shared_scopes" },
        member: false,
        value: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    {
      properties: {
        key: { const: "temporal.namespace_mode" },
        member: false,
        value: { type: "string", enum: ["per_project", "shared"] },
      },
    },
    {
      properties: {
        key: { const: "evidence.commit_timeout" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "evidence.journal.max_bytes" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      properties: {
        key: { const: "evidence.journal.ingest_interval" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "reconcile.interval" },
        member: false,
        value: { $ref: "urn:factory:common:ScheduleDuration:1" },
      },
    },
    {
      properties: {
        key: { const: "recovery.boot_deadline" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "outbox.relay_interval" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "outbox.stale_after" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "outbox.retention" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "retention.transcripts" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "retention.summaries" },
        member: false,
        value: { type: "string", pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
      },
    },
    { properties: { key: { const: "observability.capture_content" }, member: false, value: { type: "boolean" } } },
    {
      properties: {
        key: { const: "observability.trace_retention" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    {
      properties: {
        key: { const: "usage.quota.stale_after" },
        member: false,
        value: { $ref: "urn:factory:common:Duration:1" },
      },
    },
    { properties: { key: { const: "ledger.chain" }, member: false, value: { type: "string", enum: ["off", "on"] } } },
    { properties: { key: { const: "artifacts.root" }, member: false, value: { type: "string", minLength: 1 } } },
    {
      properties: {
        key: { const: "project.configuration" },
        member: false,
        value: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      properties: {
        key: { const: "decide.local.endpoint" },
        member: false,
        value: { type: "string", pattern: "^https?://[^\\s]+$" },
      },
    },
    { properties: { key: { const: "decide.local.model" }, member: false, value: { type: "string", minLength: 1 } } },
    {
      properties: { key: { const: "decide.chains.{kind}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
          },
        },
      ],
    },
    {
      properties: { key: { const: "decide.thresholds.{kind}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { type: "number", minimum: 0, maximum: 1 },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { type: "number", minimum: 0, maximum: 1 },
          },
        },
      ],
    },
    {
      properties: {
        key: { const: "decide.ship_gate.quorum_voters" },
        member: false,
        value: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    { properties: { key: { const: "auth.allow_token_in_sandbox.claude" }, member: false, value: { type: "boolean" } } },
    { properties: { key: { const: "auth.allow_token_in_sandbox.codex" }, member: false, value: { type: "boolean" } } },
    { properties: { key: { const: "auth.allow_token_in_sandbox.agy" }, member: false, value: { type: "boolean" } } },
    { properties: { key: { const: "decide.hosted.enabled" }, member: false, value: { type: "boolean" } } },
    {
      properties: { key: { const: "policy.widen.{ruleId}" } },
      oneOf: [
        {
          properties: {
            member: false,
            value: {
              type: "object",
              "x-factory-map": {
                key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
              },
              patternProperties: {
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
                  { $ref: "urn:factory:settings:PolicyWidenDelta:1" },
              },
              additionalProperties: false,
            },
          },
        },
        {
          required: ["member"],
          properties: {
            member: {
              type: "string",
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            value: { $ref: "urn:factory:settings:PolicyWidenDelta:1" },
          },
        },
      ],
    },
  ],
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsKey:1",
  title: "SettingsKey",
  description: "A key of the settings catalogue; a template key names the whole map.",
  type: "string",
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
    "session.tools",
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
    "project.configuration",
    "decide.local.endpoint",
    "decide.local.model",
    "decide.chains.{kind}",
    "decide.thresholds.{kind}",
    "decide.ship_gate.quorum_voters",
    "auth.allow_token_in_sandbox.claude",
    "auth.allow_token_in_sandbox.codex",
    "auth.allow_token_in_sandbox.agy",
    "decide.hosted.enabled",
    "policy.widen.{ruleId}",
  ],
};
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsApplyPoint:1",
  title: "SettingsApplyPoint",
  description: "When a changed settings value takes effect.",
  type: "string",
  enum: [
    "immediate",
    "next_tool_call",
    "next_egress",
    "next_dispatch",
    "next_turn",
    "next_session",
    "next_stage",
    "new_items",
  ],
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Duration:1",
  title: "Duration",
  description:
    "A duration in the compact settings form: a whole number and its unit (ms, s, m, h, d, mo). Wire fields that hold a duration otherwise use integer milliseconds in a field named ...Ms.",
  type: "string",
  pattern: "^[0-9]+(ms|s|m|h|d|mo)$",
};
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const schema47 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ScheduleDuration:1",
  title: "ScheduleDuration",
  description:
    "A positive compact settings duration of at least 1 millisecond and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1, MAX_SAFE_INTEGER].",
  type: "string",
  pattern:
    "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
};
const func1 = Object.prototype.hasOwnProperty;
const func0 = req0.default;
const func3 = req1.default;
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsKeyProvenance:1",
  title: "SettingsKeyProvenance",
  description: "Where one resolved settings value came from.",
  type: "object",
  additionalProperties: false,
  required: ["layer", "revision", "mergeRule", "widenGate"],
  properties: {
    layer: { $ref: "urn:factory:settings:SettingsLayer:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    mergeRule: { type: "string", enum: ["override", "min", "restrict", "union_deny", "set_union_minus_deny"] },
    widenGate: { type: "string", enum: ["none", "t3", "t3_citation"] },
    presetOrigin: { $ref: "urn:factory:common:Id:1" },
    grantRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsLayer:1",
  title: "SettingsLayer",
  description: "A settings layer, lowest first; defaults is written only by release promotion.",
  type: "string",
  enum: ["defaults", "machine", "user", "project", "work_type", "role", "stage", "session"],
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsKeyProvenance:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate21.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.layer === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "layer" },
        message: "must have required property '" + "layer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.revision === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.mergeRule === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "mergeRule" },
        message: "must have required property '" + "mergeRule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.widenGate === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "widenGate" },
        message: "must have required property '" + "widenGate" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "layer" ||
          key0 === "revision" ||
          key0 === "mergeRule" ||
          key0 === "widenGate" ||
          key0 === "presetOrigin" ||
          key0 === "grantRef"
        )
      ) {
        const err4 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.layer !== undefined) {
      let data0 = data.layer;
      if (typeof data0 !== "string") {
        const err5 = {
          instancePath: instancePath + "/layer",
          schemaPath: "urn:factory:settings:SettingsLayer:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
      if (
        !(
          data0 === "defaults" ||
          data0 === "machine" ||
          data0 === "user" ||
          data0 === "project" ||
          data0 === "work_type" ||
          data0 === "role" ||
          data0 === "stage" ||
          data0 === "session"
        )
      ) {
        const err6 = {
          instancePath: instancePath + "/layer",
          schemaPath: "urn:factory:settings:SettingsLayer:1/enum",
          keyword: "enum",
          params: { allowedValues: schema34.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
    if (data.revision !== undefined) {
      let data1 = data.revision;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err7 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err8 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        if (data1 < 0 || isNaN(data1)) {
          const err9 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
      }
    }
    if (data.mergeRule !== undefined) {
      let data2 = data.mergeRule;
      if (typeof data2 !== "string") {
        const err10 = {
          instancePath: instancePath + "/mergeRule",
          schemaPath: "#/properties/mergeRule/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
      if (
        !(
          data2 === "override" ||
          data2 === "min" ||
          data2 === "restrict" ||
          data2 === "union_deny" ||
          data2 === "set_union_minus_deny"
        )
      ) {
        const err11 = {
          instancePath: instancePath + "/mergeRule",
          schemaPath: "#/properties/mergeRule/enum",
          keyword: "enum",
          params: { allowedValues: schema33.properties.mergeRule.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.widenGate !== undefined) {
      let data3 = data.widenGate;
      if (typeof data3 !== "string") {
        const err12 = {
          instancePath: instancePath + "/widenGate",
          schemaPath: "#/properties/widenGate/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
      if (!(data3 === "none" || data3 === "t3" || data3 === "t3_citation")) {
        const err13 = {
          instancePath: instancePath + "/widenGate",
          schemaPath: "#/properties/widenGate/enum",
          keyword: "enum",
          params: { allowedValues: schema33.properties.widenGate.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.presetOrigin !== undefined) {
      let data4 = data.presetOrigin;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/presetOrigin",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/presetOrigin",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err15];
        } else {
          vErrors.push(err15);
        }
        errors++;
      }
    }
    if (data.grantRef !== undefined) {
      let data5 = data.grantRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err16 = {
            instancePath: instancePath + "/grantRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/grantRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
    }
  } else {
    const err18 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err18];
    } else {
      vErrors.push(err18);
    }
    errors++;
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema46 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RemindSchedule:1",
  title: "RemindSchedule",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Reminder schedule for a human step: non-empty list of positive durations, matching the bounds of OpenStepResult.remindAfterMs.",
  type: "array",
  minItems: 1,
  items: { $ref: "urn:factory:common:ScheduleDuration:1" },
};
const pattern33 = new RegExp(
  "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
  "u",
);
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RemindSchedule:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate24.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (Array.isArray(data)) {
    if (data.length < 1) {
      const err0 = {
        instancePath,
        schemaPath: "#/minItems",
        keyword: "minItems",
        params: { limit: 1 },
        message: "must NOT have fewer than 1 items",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    const len0 = data.length;
    for (let i0 = 0; i0 < len0; i0++) {
      let data0 = data[i0];
      if (typeof data0 === "string") {
        if (!pattern33.test(data0)) {
          const err1 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
            },
            message:
              'must match pattern "' +
              "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err1];
          } else {
            vErrors.push(err1);
          }
          errors++;
        }
      } else {
        const err2 = {
          instancePath: instancePath + "/" + i0,
          schemaPath: "urn:factory:common:ScheduleDuration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
    }
  } else {
    const err3 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "array" },
      message: "must be array",
    };
    if (vErrors === null) {
      vErrors = [err3];
    } else {
      vErrors.push(err3);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
const schema68 = {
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
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern91 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern65 = new RegExp("^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$", "u");
const formats0 = req2["date-time"];
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:PolicyWidenDelta:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate26.evaluated;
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
                params: { allowedValues: schema68.oneOf[0].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[0].properties.toValue.enum },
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
              if (func3(data4) < 1) {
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
              if (!pattern91.test(data6)) {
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
              if (func3(data11) < 1) {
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
              if (!pattern91.test(data13)) {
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
                params: { allowedValues: schema68.oneOf[2].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[2].properties.toValue.enum },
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
              if (func3(data18) < 1) {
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
              if (!pattern91.test(data20)) {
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
                params: { allowedValues: schema68.oneOf[3].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[3].properties.toValue.enum },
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
              if (func3(data25) < 1) {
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
              if (!pattern91.test(data27)) {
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
              if (func3(data34) < 1) {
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
              if (!pattern91.test(data36)) {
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
              if (func3(data43) < 1) {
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
              if (!pattern91.test(data45)) {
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
                params: { allowedValues: schema68.oneOf[6].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[6].properties.toValue.enum },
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
              if (func3(data50) < 1) {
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
              if (!pattern91.test(data52)) {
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
                params: { allowedValues: schema68.oneOf[7].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[7].properties.toValue.enum },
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
              if (func3(data57) < 1) {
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
              if (!pattern91.test(data59)) {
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
              if (func3(data66) < 1) {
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
              if (!pattern91.test(data68)) {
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
                params: { allowedValues: schema68.oneOf[9].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[9].properties.toValue.enum },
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
              if (func3(data73) < 1) {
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
              if (!pattern91.test(data75)) {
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
              if (func3(data80) < 1) {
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
              if (!pattern91.test(data82)) {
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
                  if (!pattern65.test(data86)) {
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
                  if (!pattern65.test(data88)) {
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
              if (func3(data89) < 1) {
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
              if (!pattern91.test(data91)) {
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
                params: { allowedValues: schema68.oneOf[12].properties.fromBaseline.enum },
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
                params: { allowedValues: schema68.oneOf[12].properties.toValue.enum },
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
              if (func3(data96) < 1) {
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
              if (!pattern91.test(data98)) {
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
              if (func3(data105) < 1) {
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
              if (!pattern91.test(data107)) {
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
  validate26.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate26.evaluated = { dynamicProps: true, dynamicItems: false };
const pattern7 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
  "u",
);
const pattern9 = new RegExp("^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$", "u");
const pattern18 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern19 = new RegExp("^[0-9]+(ms|s|m|h|d|mo)$", "u");
const pattern21 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
  "u",
);
const pattern25 = new RegExp("^(off|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern30 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
const pattern32 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern34 = new RegExp("^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$", "u");
const pattern75 = new RegExp("^(forever|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern79 = new RegExp("^https?://[^\\s]+$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:EffectiveSettings:1" */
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
    if (data.key === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "key" },
        message: "must have required property '" + "key" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.value === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "value" },
        message: "must have required property '" + "value" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.provenance === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenance" },
        message: "must have required property '" + "provenance" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.contributors === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "contributors" },
        message: "must have required property '" + "contributors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.revision === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.policyVersion === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyVersion" },
        message: "must have required property '" + "policyVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.conflicts === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "conflicts" },
        message: "must have required property '" + "conflicts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.readiness === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "readiness" },
        message: "must have required property '" + "readiness" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema31.properties, key0)) {
        const err8 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
    }
    if (data.key !== undefined) {
      let data0 = data.key;
      if (typeof data0 !== "string") {
        const err9 = {
          instancePath: instancePath + "/key",
          schemaPath: "urn:factory:settings:SettingsKey:1/type",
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
      if (
        !(
          data0 === "project.skills.follow" ||
          data0 === "project.skills.source" ||
          data0 === "runtime.resolve_at" ||
          data0 === "project.work_types.{id}.pack_version" ||
          data0 === "pack.work_type.{id}.migrate_in_flight" ||
          data0 === "promotion.strategy.{kind}" ||
          data0 === "machine.release.channel" ||
          data0 === "project.release.allow_canary" ||
          data0 === "user.release.canary_scope" ||
          data0 === "user.release.promote_after" ||
          data0 === "user.release.rollback_on" ||
          data0 === "user.release.auto_rollback" ||
          data0 === "user.release.max_live_builds" ||
          data0 === "user.evals.schedule" ||
          data0 === "providers.cli_update_cadence" ||
          data0 === "contracts.supported_majors" ||
          data0 === "machine.parallelism.max_sessions" ||
          data0 === "machine.parallelism.provider.claude" ||
          data0 === "machine.parallelism.provider.codex" ||
          data0 === "machine.parallelism.provider.agy" ||
          data0 === "machine.concurrency.communicator_reserve" ||
          data0 === "user.parallelism.global_max" ||
          data0 === "project.parallelism.max_sessions" ||
          data0 === "project.parallelism.per_item" ||
          data0 === "leases.max_wait_hold" ||
          data0 === "items.max_lineage_depth" ||
          data0 === "work_type.{id}.loop_caps.{edge}" ||
          data0 === "limits.max_transitions" ||
          data0 === "poc.box_action" ||
          data0 === "poc.time_box" ||
          data0 === "bug.needs_info.auto_close_after" ||
          data0 === "intake.self_improvement.enabled" ||
          data0 === "project.intake.untrusted_comments" ||
          data0 === "project.missing_credential.route" ||
          data0 === "project.release.on_partial" ||
          data0 === "project.incident.auto_rollback" ||
          data0 === "run.turns_per_history" ||
          data0 === "run.idle_sandbox_ttl" ||
          data0 === "run.max_recoveries" ||
          data0 === "run.on_backbone_unavailable" ||
          data0 === "item.history_soft_limit" ||
          data0 === "pack.runs.resume_policy" ||
          data0 === "channel.delivery" ||
          data0 === "redirect_on_dead_addressee" ||
          data0 === "channel.ask_deadline" ||
          data0 === "channel.spawn_on_ask" ||
          data0 === "project.channel.steer_from_roles" ||
          data0 === "project.steer.verify" ||
          data0 === "project.steer.on_violation" ||
          data0 === "user.attach.default_mode" ||
          data0 === "project.attach.interactive_allowed" ||
          data0 === "machine.attach.transport" ||
          data0 === "user.communication.steer_confirm" ||
          data0 === "communicator.live_checkin" ||
          data0 === "spend.warn_thresholds" ||
          data0 === "spend.hard_cap" ||
          data0 === "session.skills" ||
          data0 === "session.tools" ||
          data0 === "check_in.triggers" ||
          data0 === "human_step.remind_schedule" ||
          data0 === "machine.providers.claude.cli_version" ||
          data0 === "machine.providers.codex.cli_version" ||
          data0 === "machine.providers.agy.cli_version" ||
          data0 === "machine.providers.claude.self_test" ||
          data0 === "machine.providers.codex.self_test" ||
          data0 === "machine.providers.agy.self_test" ||
          data0 === "machine.providers.claude" ||
          data0 === "machine.providers.codex" ||
          data0 === "machine.providers.agy" ||
          data0 === "machine.capabilities" ||
          data0 === "user.model_profiles.{id}" ||
          data0 === "project.bindings.{role}" ||
          data0 === "project.bindings.removal_mode" ||
          data0 === "failover.wait_under" ||
          data0 === "failover.on_exhausted" ||
          data0 === "project.placement" ||
          data0 === "policy.preset" ||
          data0 === "policy.hard_deny" ||
          data0 === "policy.protected_paths" ||
          data0 === "policy.approval.action_ttl" ||
          data0 === "policy.cache_max_age" ||
          data0 === "policy.approval.t2_quorum_allowed" ||
          data0 === "approvals.approver" ||
          data0 === "approvals.structured_facts_model" ||
          data0 === "project.ship_gate.policy" ||
          data0 === "project.boundary" ||
          data0 === "project.trust.sources" ||
          data0 === "taint.pinned_dependencies" ||
          data0 === "ci.tainted_mode" ||
          data0 === "project.ci.runners" ||
          data0 === "research.sensitive_web" ||
          data0 === "research.release.max_bytes" ||
          data0 === "research.trusted_origins" ||
          data0 === "policy.research.mode" ||
          data0 === "secrets.on_detect" ||
          data0 === "project.knowledge.shared_scopes" ||
          data0 === "temporal.namespace_mode" ||
          data0 === "evidence.commit_timeout" ||
          data0 === "evidence.journal.max_bytes" ||
          data0 === "evidence.journal.ingest_interval" ||
          data0 === "reconcile.interval" ||
          data0 === "recovery.boot_deadline" ||
          data0 === "outbox.relay_interval" ||
          data0 === "outbox.stale_after" ||
          data0 === "outbox.retention" ||
          data0 === "retention.transcripts" ||
          data0 === "retention.summaries" ||
          data0 === "observability.capture_content" ||
          data0 === "observability.trace_retention" ||
          data0 === "usage.quota.stale_after" ||
          data0 === "ledger.chain" ||
          data0 === "artifacts.root" ||
          data0 === "project.configuration" ||
          data0 === "decide.local.endpoint" ||
          data0 === "decide.local.model" ||
          data0 === "decide.chains.{kind}" ||
          data0 === "decide.thresholds.{kind}" ||
          data0 === "decide.ship_gate.quorum_voters" ||
          data0 === "auth.allow_token_in_sandbox.claude" ||
          data0 === "auth.allow_token_in_sandbox.codex" ||
          data0 === "auth.allow_token_in_sandbox.agy" ||
          data0 === "decide.hosted.enabled" ||
          data0 === "policy.widen.{ruleId}"
        )
      ) {
        const err10 = {
          instancePath: instancePath + "/key",
          schemaPath: "urn:factory:settings:SettingsKey:1/enum",
          keyword: "enum",
          params: { allowedValues: schema32.enum },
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
    if (data.member !== undefined) {
      if (typeof data.member !== "string") {
        const err11 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/properties/member/type",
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
    }
    if (data.provenance !== undefined) {
      if (
        !validate21(data.provenance, {
          instancePath: instancePath + "/provenance",
          parentData: data,
          parentDataProperty: "provenance",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
      }
    }
    if (data.contributors !== undefined) {
      let data3 = data.contributors;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate21(data3[i0], {
              instancePath: instancePath + "/contributors/" + i0,
              parentData: data3,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/contributors",
          schemaPath: "#/properties/contributors/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
    if (data.revision !== undefined) {
      let data5 = data.revision;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err13 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 9007199254740991 || isNaN(data5)) {
          const err14 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data5 < 0 || isNaN(data5)) {
          const err15 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.policyVersion !== undefined) {
      let data6 = data.policyVersion;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err16 = {
          instancePath: instancePath + "/policyVersion",
          schemaPath: "#/properties/policyVersion/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 9007199254740991 || isNaN(data6)) {
          const err17 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data6 < 0 || isNaN(data6)) {
          const err18 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
      }
    }
    if (data.pendingApplyPoint !== undefined) {
      let data7 = data.pendingApplyPoint;
      if (typeof data7 !== "string") {
        const err19 = {
          instancePath: instancePath + "/pendingApplyPoint",
          schemaPath: "urn:factory:settings:SettingsApplyPoint:1/type",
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
      if (
        !(
          data7 === "immediate" ||
          data7 === "next_tool_call" ||
          data7 === "next_egress" ||
          data7 === "next_dispatch" ||
          data7 === "next_turn" ||
          data7 === "next_session" ||
          data7 === "next_stage" ||
          data7 === "new_items"
        )
      ) {
        const err20 = {
          instancePath: instancePath + "/pendingApplyPoint",
          schemaPath: "urn:factory:settings:SettingsApplyPoint:1/enum",
          keyword: "enum",
          params: { allowedValues: schema37.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err20];
        } else {
          vErrors.push(err20);
        }
        errors++;
      }
    }
    if (data.conflicts !== undefined) {
      let data8 = data.conflicts;
      if (Array.isArray(data8)) {
        const len1 = data8.length;
        for (let i1 = 0; i1 < len1; i1++) {
          if ("invalid_override" !== data8[i1]) {
            const err21 = {
              instancePath: instancePath + "/conflicts/" + i1,
              schemaPath: "#/properties/conflicts/items/const",
              keyword: "const",
              params: { allowedValue: "invalid_override" },
              message: "must be equal to constant",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
        }
        let i2 = data8.length;
        let j0;
        if (i2 > 1) {
          outer0: for (; i2--; ) {
            for (j0 = i2; j0--; ) {
              if (func0(data8[i2], data8[j0])) {
                const err22 = {
                  instancePath: instancePath + "/conflicts",
                  schemaPath: "#/properties/conflicts/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i2, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err22];
                } else {
                  vErrors.push(err22);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err23 = {
          instancePath: instancePath + "/conflicts",
          schemaPath: "#/properties/conflicts/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
    }
    if (data.readiness !== undefined) {
      let data10 = data.readiness;
      if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
        if (data10.status === undefined) {
          const err24 = {
            instancePath: instancePath + "/readiness",
            schemaPath: "#/properties/readiness/required",
            keyword: "required",
            params: { missingProperty: "status" },
            message: "must have required property '" + "status" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (data10.codes === undefined) {
          const err25 = {
            instancePath: instancePath + "/readiness",
            schemaPath: "#/properties/readiness/required",
            keyword: "required",
            params: { missingProperty: "codes" },
            message: "must have required property '" + "codes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err25];
          } else {
            vErrors.push(err25);
          }
          errors++;
        }
        for (const key1 in data10) {
          if (!(key1 === "status" || key1 === "codes")) {
            const err26 = {
              instancePath: instancePath + "/readiness",
              schemaPath: "#/properties/readiness/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
        }
        if (data10.status !== undefined) {
          let data11 = data10.status;
          if (typeof data11 !== "string") {
            const err27 = {
              instancePath: instancePath + "/readiness/status",
              schemaPath: "#/properties/readiness/properties/status/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          if (!(data11 === "ready" || data11 === "blocked" || data11 === "degraded")) {
            const err28 = {
              instancePath: instancePath + "/readiness/status",
              schemaPath: "#/properties/readiness/properties/status/enum",
              keyword: "enum",
              params: { allowedValues: schema31.properties.readiness.properties.status.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
        }
        if (data10.codes !== undefined) {
          let data12 = data10.codes;
          if (Array.isArray(data12)) {
            const len2 = data12.length;
            for (let i3 = 0; i3 < len2; i3++) {
              let data13 = data12[i3];
              if (typeof data13 !== "string") {
                const err29 = {
                  instancePath: instancePath + "/readiness/codes/" + i3,
                  schemaPath: "#/properties/readiness/properties/codes/items/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err29];
                } else {
                  vErrors.push(err29);
                }
                errors++;
              }
              if (
                !(
                  data13 === "missing_binding" ||
                  data13 === "unverified_binding" ||
                  data13 === "invalid_override" ||
                  data13 === "missing_profile" ||
                  data13 === "auto_ship_unavailable" ||
                  data13 === "expired_widen"
                )
              ) {
                const err30 = {
                  instancePath: instancePath + "/readiness/codes/" + i3,
                  schemaPath: "#/properties/readiness/properties/codes/items/enum",
                  keyword: "enum",
                  params: { allowedValues: schema31.properties.readiness.properties.codes.items.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err30];
                } else {
                  vErrors.push(err30);
                }
                errors++;
              }
            }
            let i4 = data12.length;
            let j1;
            if (i4 > 1) {
              const indices0 = {};
              for (; i4--; ) {
                let item0 = data12[i4];
                if (typeof item0 !== "string") {
                  continue;
                }
                if (typeof indices0[item0] == "number") {
                  j1 = indices0[item0];
                  const err31 = {
                    instancePath: instancePath + "/readiness/codes",
                    schemaPath: "#/properties/readiness/properties/codes/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i4, j: j1 },
                    message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err31];
                  } else {
                    vErrors.push(err31);
                  }
                  errors++;
                  break;
                }
                indices0[item0] = i4;
              }
            }
          } else {
            const err32 = {
              instancePath: instancePath + "/readiness/codes",
              schemaPath: "#/properties/readiness/properties/codes/type",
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
      } else {
        const err33 = {
          instancePath: instancePath + "/readiness",
          schemaPath: "#/properties/readiness/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err33];
        } else {
          vErrors.push(err33);
        }
        errors++;
      }
    }
    const tag0 = data.key;
    if (typeof tag0 == "string") {
      if (tag0 === "project.skills.follow") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.skills.follow" !== data.key) {
              const err34 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/0/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.skills.follow" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err35 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data16 = data.value;
            if (typeof data16 !== "string") {
              const err36 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
            if (!(data16 === "promoted" || data16 === "pinned")) {
              const err37 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/0/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[0].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.skills.source") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.skills.source" !== data.key) {
              const err38 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/1/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.skills.source" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err39 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/1/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err39];
            } else {
              vErrors.push(err39);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data19 = data.value;
            if (typeof data19 === "string") {
              if (!pattern4.test(data19)) {
                const err40 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err40];
                } else {
                  vErrors.push(err40);
                }
                errors++;
              }
            } else {
              const err41 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "runtime.resolve_at") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("runtime.resolve_at" !== data.key) {
              const err42 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/2/properties/key/const",
                keyword: "const",
                params: { allowedValue: "runtime.resolve_at" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err43 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/2/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data22 = data.value;
            if (typeof data22 !== "string") {
              const err44 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/2/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err44];
              } else {
                vErrors.push(err44);
              }
              errors++;
            }
            if (!(data22 === "stage" || data22 === "session")) {
              const err45 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/2/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[2].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.work_types.{id}.pack_version") {
        const _errs46 = errors;
        let valid21 = false;
        let passing0 = null;
        const _errs47 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err46 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/3/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data24 = data.value;
            if (data24 && typeof data24 == "object" && !Array.isArray(data24)) {
              for (const key2 in data24) {
                if (!pattern7.test(key2)) {
                  const err47 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/3/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err47];
                  } else {
                    vErrors.push(err47);
                  }
                  errors++;
                }
              }
              for (const key3 in data24) {
                if (pattern7.test(key3)) {
                  let data25 = data24[key3];
                  if (typeof data25 === "string") {
                    if (!pattern9.test(data25)) {
                      const err48 = {
                        instancePath: instancePath + "/value/" + key3.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/3/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/pattern",
                        keyword: "pattern",
                        params: { pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
                        message:
                          'must match pattern "' +
                          "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" +
                          '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err48];
                      } else {
                        vErrors.push(err48);
                      }
                      errors++;
                    }
                  } else {
                    const err49 = {
                      instancePath: instancePath + "/value/" + key3.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/3/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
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
                }
              }
            } else {
              const err50 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/3/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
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
        var _valid0 = _errs47 === errors;
        if (_valid0) {
          valid21 = true;
          passing0 = 0;
          var props0 = {};
          props0.member = true;
          props0.value = true;
        }
        const _errs53 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err51 = {
              instancePath,
              schemaPath: "#/oneOf/3/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err51];
            } else {
              vErrors.push(err51);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data26 = data.member;
            if (typeof data26 === "string") {
              if (!pattern7.test(data26)) {
                const err52 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/3/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err52];
                } else {
                  vErrors.push(err52);
                }
                errors++;
              }
            } else {
              const err53 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/3/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err53];
              } else {
                vErrors.push(err53);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data27 = data.value;
            if (typeof data27 === "string") {
              if (!pattern9.test(data27)) {
                const err54 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/3/oneOf/1/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
                  message:
                    'must match pattern "' + "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err54];
                } else {
                  vErrors.push(err54);
                }
                errors++;
              }
            } else {
              const err55 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/3/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err55];
              } else {
                vErrors.push(err55);
              }
              errors++;
            }
          }
        }
        var _valid0 = _errs53 === errors;
        if (_valid0 && valid21) {
          valid21 = false;
          passing0 = [passing0, 1];
        } else {
          if (_valid0) {
            valid21 = true;
            passing0 = 1;
            if (props0 !== true) {
              props0 = props0 || {};
              props0.member = true;
              props0.value = true;
            }
          }
        }
        if (!valid21) {
          const err56 = {
            instancePath,
            schemaPath: "#/oneOf/3/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing0 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err56];
          } else {
            vErrors.push(err56);
          }
          errors++;
        } else {
          errors = _errs46;
          if (vErrors !== null) {
            if (_errs46) {
              vErrors.length = _errs46;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props0 !== true) {
            props0 = props0 || {};
            props0.key = true;
          }
          if (data.key !== undefined) {
            if ("project.work_types.{id}.pack_version" !== data.key) {
              const err57 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/3/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.work_types.{id}.pack_version" },
                message: "must be equal to constant",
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
      } else if (tag0 === "pack.work_type.{id}.migrate_in_flight") {
        const _errs60 = errors;
        let valid27 = false;
        let passing1 = null;
        const _errs61 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err58 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/4/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err58];
            } else {
              vErrors.push(err58);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data30 = data.value;
            if (data30 && typeof data30 == "object" && !Array.isArray(data30)) {
              for (const key4 in data30) {
                if (!pattern7.test(key4)) {
                  const err59 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/4/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key4 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err59];
                  } else {
                    vErrors.push(err59);
                  }
                  errors++;
                }
              }
              for (const key5 in data30) {
                if (pattern7.test(key5)) {
                  let data31 = data30[key5];
                  if (typeof data31 !== "string") {
                    const err60 = {
                      instancePath: instancePath + "/value/" + key5.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/4/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err60];
                    } else {
                      vErrors.push(err60);
                    }
                    errors++;
                  }
                  if (!(data31 === "never" || data31 === "eligible_boundary")) {
                    const err61 = {
                      instancePath: instancePath + "/value/" + key5.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/4/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema31.oneOf[4].oneOf[0].properties.value.patternProperties[
                            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                          ].enum,
                      },
                      message: "must be equal to one of the allowed values",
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
            } else {
              const err62 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/4/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
            }
          }
        }
        var _valid1 = _errs61 === errors;
        if (_valid1) {
          valid27 = true;
          passing1 = 0;
          var props1 = {};
          props1.member = true;
          props1.value = true;
        }
        const _errs67 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err63 = {
              instancePath,
              schemaPath: "#/oneOf/4/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err63];
            } else {
              vErrors.push(err63);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data32 = data.member;
            if (typeof data32 === "string") {
              if (!pattern7.test(data32)) {
                const err64 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/4/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err64];
                } else {
                  vErrors.push(err64);
                }
                errors++;
              }
            } else {
              const err65 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/4/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data33 = data.value;
            if (typeof data33 !== "string") {
              const err66 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/4/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err66];
              } else {
                vErrors.push(err66);
              }
              errors++;
            }
            if (!(data33 === "never" || data33 === "eligible_boundary")) {
              const err67 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/4/oneOf/1/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[4].oneOf[1].properties.value.enum },
                message: "must be equal to one of the allowed values",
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
        var _valid1 = _errs67 === errors;
        if (_valid1 && valid27) {
          valid27 = false;
          passing1 = [passing1, 1];
        } else {
          if (_valid1) {
            valid27 = true;
            passing1 = 1;
            if (props1 !== true) {
              props1 = props1 || {};
              props1.member = true;
              props1.value = true;
            }
          }
        }
        if (!valid27) {
          const err68 = {
            instancePath,
            schemaPath: "#/oneOf/4/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing1 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err68];
          } else {
            vErrors.push(err68);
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
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props1 !== true) {
            props1 = props1 || {};
            props1.key = true;
          }
          if (data.key !== undefined) {
            if ("pack.work_type.{id}.migrate_in_flight" !== data.key) {
              const err69 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/4/properties/key/const",
                keyword: "const",
                params: { allowedValue: "pack.work_type.{id}.migrate_in_flight" },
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
        }
      } else if (tag0 === "promotion.strategy.{kind}") {
        const _errs74 = errors;
        let valid33 = false;
        let passing2 = null;
        const _errs75 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err70 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/5/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err70];
            } else {
              vErrors.push(err70);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data36 = data.value;
            if (data36 && typeof data36 == "object" && !Array.isArray(data36)) {
              for (const key6 in data36) {
                if (!pattern7.test(key6)) {
                  const err71 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/5/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key6 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err71];
                  } else {
                    vErrors.push(err71);
                  }
                  errors++;
                }
              }
              for (const key7 in data36) {
                if (pattern7.test(key7)) {
                  let data37 = data36[key7];
                  if (typeof data37 !== "string") {
                    const err72 = {
                      instancePath: instancePath + "/value/" + key7.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/5/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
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
                  if (!(data37 === "all_at_once" || data37 === "canary")) {
                    const err73 = {
                      instancePath: instancePath + "/value/" + key7.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/5/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema31.oneOf[5].oneOf[0].properties.value.patternProperties[
                            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                          ].enum,
                      },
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
              }
            } else {
              const err74 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/5/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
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
        var _valid2 = _errs75 === errors;
        if (_valid2) {
          valid33 = true;
          passing2 = 0;
          var props2 = {};
          props2.member = true;
          props2.value = true;
        }
        const _errs81 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err75 = {
              instancePath,
              schemaPath: "#/oneOf/5/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err75];
            } else {
              vErrors.push(err75);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data38 = data.member;
            if (typeof data38 === "string") {
              if (!pattern7.test(data38)) {
                const err76 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/5/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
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
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/5/oneOf/1/properties/member/type",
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
          if (data.value !== undefined) {
            let data39 = data.value;
            if (typeof data39 !== "string") {
              const err78 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/5/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err78];
              } else {
                vErrors.push(err78);
              }
              errors++;
            }
            if (!(data39 === "all_at_once" || data39 === "canary")) {
              const err79 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/5/oneOf/1/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[5].oneOf[1].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err79];
              } else {
                vErrors.push(err79);
              }
              errors++;
            }
          }
        }
        var _valid2 = _errs81 === errors;
        if (_valid2 && valid33) {
          valid33 = false;
          passing2 = [passing2, 1];
        } else {
          if (_valid2) {
            valid33 = true;
            passing2 = 1;
            if (props2 !== true) {
              props2 = props2 || {};
              props2.member = true;
              props2.value = true;
            }
          }
        }
        if (!valid33) {
          const err80 = {
            instancePath,
            schemaPath: "#/oneOf/5/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing2 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err80];
          } else {
            vErrors.push(err80);
          }
          errors++;
        } else {
          errors = _errs74;
          if (vErrors !== null) {
            if (_errs74) {
              vErrors.length = _errs74;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props2 !== true) {
            props2 = props2 || {};
            props2.key = true;
          }
          if (data.key !== undefined) {
            if ("promotion.strategy.{kind}" !== data.key) {
              const err81 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/5/properties/key/const",
                keyword: "const",
                params: { allowedValue: "promotion.strategy.{kind}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err81];
              } else {
                vErrors.push(err81);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.release.channel") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.release.channel" !== data.key) {
              const err82 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/6/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.release.channel" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err82];
              } else {
                vErrors.push(err82);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err83 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/6/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err83];
            } else {
              vErrors.push(err83);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data43 = data.value;
            if (typeof data43 !== "string") {
              const err84 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/6/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err84];
              } else {
                vErrors.push(err84);
              }
              errors++;
            }
            if (!(data43 === "stable" || data43 === "candidate")) {
              const err85 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/6/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[6].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err85];
              } else {
                vErrors.push(err85);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.release.allow_canary") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.release.allow_canary" !== data.key) {
              const err86 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/7/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.release.allow_canary" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err86];
              } else {
                vErrors.push(err86);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err87 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/7/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err87];
            } else {
              vErrors.push(err87);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err88 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/7/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err88];
              } else {
                vErrors.push(err88);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.release.canary_scope") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.release.canary_scope" !== data.key) {
              const err89 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/8/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.release.canary_scope" },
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
          if (data.member !== undefined) {
            const err90 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/8/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err90];
            } else {
              vErrors.push(err90);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data49 = data.value;
            if (data49 && typeof data49 == "object" && !Array.isArray(data49)) {
              if (data49.work_types === undefined) {
                const err91 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/8/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "work_types" },
                  message: "must have required property '" + "work_types" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err91];
                } else {
                  vErrors.push(err91);
                }
                errors++;
              }
              if (data49.share === undefined) {
                const err92 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/8/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "share" },
                  message: "must have required property '" + "share" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err92];
                } else {
                  vErrors.push(err92);
                }
                errors++;
              }
              if (data49.soak_runs === undefined) {
                const err93 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/8/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "soak_runs" },
                  message: "must have required property '" + "soak_runs" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err93];
                } else {
                  vErrors.push(err93);
                }
                errors++;
              }
              if (data49.reversible_only === undefined) {
                const err94 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/8/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "reversible_only" },
                  message: "must have required property '" + "reversible_only" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err94];
                } else {
                  vErrors.push(err94);
                }
                errors++;
              }
              for (const key8 in data49) {
                if (
                  !(key8 === "work_types" || key8 === "share" || key8 === "soak_runs" || key8 === "reversible_only")
                ) {
                  const err95 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/8/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key8 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err95];
                  } else {
                    vErrors.push(err95);
                  }
                  errors++;
                }
              }
              if (data49.work_types !== undefined) {
                let data50 = data49.work_types;
                if (Array.isArray(data50)) {
                  const len3 = data50.length;
                  for (let i5 = 0; i5 < len3; i5++) {
                    let data51 = data50[i5];
                    if (typeof data51 === "string") {
                      if (!pattern18.test(data51)) {
                        const err96 = {
                          instancePath: instancePath + "/value/work_types/" + i5,
                          schemaPath: "#/oneOf/8/properties/value/properties/work_types/items/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err96];
                        } else {
                          vErrors.push(err96);
                        }
                        errors++;
                      }
                    } else {
                      const err97 = {
                        instancePath: instancePath + "/value/work_types/" + i5,
                        schemaPath: "#/oneOf/8/properties/value/properties/work_types/items/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err97];
                      } else {
                        vErrors.push(err97);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err98 = {
                    instancePath: instancePath + "/value/work_types",
                    schemaPath: "#/oneOf/8/properties/value/properties/work_types/type",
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
              if (data49.share !== undefined) {
                let data52 = data49.share;
                if (typeof data52 == "number" && isFinite(data52)) {
                  if (data52 > 1 || isNaN(data52)) {
                    const err99 = {
                      instancePath: instancePath + "/value/share",
                      schemaPath: "#/oneOf/8/properties/value/properties/share/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 1 },
                      message: "must be <= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err99];
                    } else {
                      vErrors.push(err99);
                    }
                    errors++;
                  }
                  if (data52 < 0 || isNaN(data52)) {
                    const err100 = {
                      instancePath: instancePath + "/value/share",
                      schemaPath: "#/oneOf/8/properties/value/properties/share/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
                    };
                    if (vErrors === null) {
                      vErrors = [err100];
                    } else {
                      vErrors.push(err100);
                    }
                    errors++;
                  }
                } else {
                  const err101 = {
                    instancePath: instancePath + "/value/share",
                    schemaPath: "#/oneOf/8/properties/value/properties/share/type",
                    keyword: "type",
                    params: { type: "number" },
                    message: "must be number",
                  };
                  if (vErrors === null) {
                    vErrors = [err101];
                  } else {
                    vErrors.push(err101);
                  }
                  errors++;
                }
              }
              if (data49.soak_runs !== undefined) {
                let data53 = data49.soak_runs;
                if (!(typeof data53 == "number" && !(data53 % 1) && !isNaN(data53) && isFinite(data53))) {
                  const err102 = {
                    instancePath: instancePath + "/value/soak_runs",
                    schemaPath: "#/oneOf/8/properties/value/properties/soak_runs/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err102];
                  } else {
                    vErrors.push(err102);
                  }
                  errors++;
                }
                if (typeof data53 == "number" && isFinite(data53)) {
                  if (data53 > 9007199254740991 || isNaN(data53)) {
                    const err103 = {
                      instancePath: instancePath + "/value/soak_runs",
                      schemaPath: "#/oneOf/8/properties/value/properties/soak_runs/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err103];
                    } else {
                      vErrors.push(err103);
                    }
                    errors++;
                  }
                  if (data53 < 1 || isNaN(data53)) {
                    const err104 = {
                      instancePath: instancePath + "/value/soak_runs",
                      schemaPath: "#/oneOf/8/properties/value/properties/soak_runs/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err104];
                    } else {
                      vErrors.push(err104);
                    }
                    errors++;
                  }
                }
              }
              if (data49.reversible_only !== undefined) {
                if (typeof data49.reversible_only !== "boolean") {
                  const err105 = {
                    instancePath: instancePath + "/value/reversible_only",
                    schemaPath: "#/oneOf/8/properties/value/properties/reversible_only/type",
                    keyword: "type",
                    params: { type: "boolean" },
                    message: "must be boolean",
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
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/8/properties/value/type",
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
          }
        }
      } else if (tag0 === "user.release.promote_after") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.release.promote_after" !== data.key) {
              const err107 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/9/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.release.promote_after" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err107];
              } else {
                vErrors.push(err107);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err108 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/9/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err108];
            } else {
              vErrors.push(err108);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data57 = data.value;
            if (data57 && typeof data57 == "object" && !Array.isArray(data57)) {
              if (data57.exposed_items === undefined) {
                const err109 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/9/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "exposed_items" },
                  message: "must have required property '" + "exposed_items" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err109];
                } else {
                  vErrors.push(err109);
                }
                errors++;
              }
              if (data57.max_failures === undefined) {
                const err110 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/9/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "max_failures" },
                  message: "must have required property '" + "max_failures" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err110];
                } else {
                  vErrors.push(err110);
                }
                errors++;
              }
              if (data57.required_capabilities_exercised === undefined) {
                const err111 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/9/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "required_capabilities_exercised" },
                  message: "must have required property '" + "required_capabilities_exercised" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err111];
                } else {
                  vErrors.push(err111);
                }
                errors++;
              }
              for (const key9 in data57) {
                if (
                  !(key9 === "exposed_items" || key9 === "max_failures" || key9 === "required_capabilities_exercised")
                ) {
                  const err112 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/9/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key9 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err112];
                  } else {
                    vErrors.push(err112);
                  }
                  errors++;
                }
              }
              if (data57.exposed_items !== undefined) {
                let data58 = data57.exposed_items;
                if (!(typeof data58 == "number" && !(data58 % 1) && !isNaN(data58) && isFinite(data58))) {
                  const err113 = {
                    instancePath: instancePath + "/value/exposed_items",
                    schemaPath: "#/oneOf/9/properties/value/properties/exposed_items/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err113];
                  } else {
                    vErrors.push(err113);
                  }
                  errors++;
                }
                if (typeof data58 == "number" && isFinite(data58)) {
                  if (data58 > 9007199254740991 || isNaN(data58)) {
                    const err114 = {
                      instancePath: instancePath + "/value/exposed_items",
                      schemaPath: "#/oneOf/9/properties/value/properties/exposed_items/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err114];
                    } else {
                      vErrors.push(err114);
                    }
                    errors++;
                  }
                  if (data58 < 1 || isNaN(data58)) {
                    const err115 = {
                      instancePath: instancePath + "/value/exposed_items",
                      schemaPath: "#/oneOf/9/properties/value/properties/exposed_items/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err115];
                    } else {
                      vErrors.push(err115);
                    }
                    errors++;
                  }
                }
              }
              if (data57.max_failures !== undefined) {
                let data59 = data57.max_failures;
                if (!(typeof data59 == "number" && !(data59 % 1) && !isNaN(data59) && isFinite(data59))) {
                  const err116 = {
                    instancePath: instancePath + "/value/max_failures",
                    schemaPath: "#/oneOf/9/properties/value/properties/max_failures/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err116];
                  } else {
                    vErrors.push(err116);
                  }
                  errors++;
                }
                if (typeof data59 == "number" && isFinite(data59)) {
                  if (data59 > 9007199254740991 || isNaN(data59)) {
                    const err117 = {
                      instancePath: instancePath + "/value/max_failures",
                      schemaPath: "#/oneOf/9/properties/value/properties/max_failures/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err117];
                    } else {
                      vErrors.push(err117);
                    }
                    errors++;
                  }
                  if (data59 < 0 || isNaN(data59)) {
                    const err118 = {
                      instancePath: instancePath + "/value/max_failures",
                      schemaPath: "#/oneOf/9/properties/value/properties/max_failures/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
                    };
                    if (vErrors === null) {
                      vErrors = [err118];
                    } else {
                      vErrors.push(err118);
                    }
                    errors++;
                  }
                }
              }
              if (data57.required_capabilities_exercised !== undefined) {
                if (typeof data57.required_capabilities_exercised !== "boolean") {
                  const err119 = {
                    instancePath: instancePath + "/value/required_capabilities_exercised",
                    schemaPath: "#/oneOf/9/properties/value/properties/required_capabilities_exercised/type",
                    keyword: "type",
                    params: { type: "boolean" },
                    message: "must be boolean",
                  };
                  if (vErrors === null) {
                    vErrors = [err119];
                  } else {
                    vErrors.push(err119);
                  }
                  errors++;
                }
              }
            } else {
              const err120 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/9/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err120];
              } else {
                vErrors.push(err120);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.release.rollback_on") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.release.rollback_on" !== data.key) {
              const err121 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/10/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.release.rollback_on" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err121];
              } else {
                vErrors.push(err121);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err122 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/10/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err122];
            } else {
              vErrors.push(err122);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data63 = data.value;
            if (data63 && typeof data63 == "object" && !Array.isArray(data63)) {
              if (data63.same_signature_occurrences === undefined) {
                const err123 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/10/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "same_signature_occurrences" },
                  message: "must have required property '" + "same_signature_occurrences" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err123];
                } else {
                  vErrors.push(err123);
                }
                errors++;
              }
              for (const key10 in data63) {
                if (!(key10 === "same_signature_occurrences")) {
                  const err124 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/10/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key10 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err124];
                  } else {
                    vErrors.push(err124);
                  }
                  errors++;
                }
              }
              if (data63.same_signature_occurrences !== undefined) {
                let data64 = data63.same_signature_occurrences;
                if (!(typeof data64 == "number" && !(data64 % 1) && !isNaN(data64) && isFinite(data64))) {
                  const err125 = {
                    instancePath: instancePath + "/value/same_signature_occurrences",
                    schemaPath: "#/oneOf/10/properties/value/properties/same_signature_occurrences/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err125];
                  } else {
                    vErrors.push(err125);
                  }
                  errors++;
                }
                if (typeof data64 == "number" && isFinite(data64)) {
                  if (data64 > 9007199254740991 || isNaN(data64)) {
                    const err126 = {
                      instancePath: instancePath + "/value/same_signature_occurrences",
                      schemaPath: "#/oneOf/10/properties/value/properties/same_signature_occurrences/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err126];
                    } else {
                      vErrors.push(err126);
                    }
                    errors++;
                  }
                  if (data64 < 1 || isNaN(data64)) {
                    const err127 = {
                      instancePath: instancePath + "/value/same_signature_occurrences",
                      schemaPath: "#/oneOf/10/properties/value/properties/same_signature_occurrences/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err127];
                    } else {
                      vErrors.push(err127);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err128 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/10/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err128];
              } else {
                vErrors.push(err128);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.release.auto_rollback") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.release.auto_rollback" !== data.key) {
              const err129 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/11/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.release.auto_rollback" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err129];
              } else {
                vErrors.push(err129);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err130 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/11/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err130];
            } else {
              vErrors.push(err130);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err131 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/11/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err131];
              } else {
                vErrors.push(err131);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.release.max_live_builds") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.release.max_live_builds" !== data.key) {
              const err132 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/12/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.release.max_live_builds" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err132];
              } else {
                vErrors.push(err132);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err133 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/12/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err133];
            } else {
              vErrors.push(err133);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data70 = data.value;
            if (!(typeof data70 == "number" && !(data70 % 1) && !isNaN(data70) && isFinite(data70))) {
              const err134 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/12/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err134];
              } else {
                vErrors.push(err134);
              }
              errors++;
            }
            if (typeof data70 == "number" && isFinite(data70)) {
              if (data70 > 2 || isNaN(data70)) {
                const err135 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/12/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 2 },
                  message: "must be <= 2",
                };
                if (vErrors === null) {
                  vErrors = [err135];
                } else {
                  vErrors.push(err135);
                }
                errors++;
              }
              if (data70 < 1 || isNaN(data70)) {
                const err136 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/12/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err136];
                } else {
                  vErrors.push(err136);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "user.evals.schedule") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.evals.schedule" !== data.key) {
              const err137 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/13/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.evals.schedule" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err137];
              } else {
                vErrors.push(err137);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err138 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/13/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err138];
            } else {
              vErrors.push(err138);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data73 = data.value;
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.nightly === undefined) {
                const err139 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/13/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "nightly" },
                  message: "must have required property '" + "nightly" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err139];
                } else {
                  vErrors.push(err139);
                }
                errors++;
              }
              if (data73.on_candidate_change === undefined) {
                const err140 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/13/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "on_candidate_change" },
                  message: "must have required property '" + "on_candidate_change" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err140];
                } else {
                  vErrors.push(err140);
                }
                errors++;
              }
              for (const key11 in data73) {
                if (!(key11 === "nightly" || key11 === "on_candidate_change")) {
                  const err141 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/13/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key11 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err141];
                  } else {
                    vErrors.push(err141);
                  }
                  errors++;
                }
              }
              if (data73.nightly !== undefined) {
                if (typeof data73.nightly !== "boolean") {
                  const err142 = {
                    instancePath: instancePath + "/value/nightly",
                    schemaPath: "#/oneOf/13/properties/value/properties/nightly/type",
                    keyword: "type",
                    params: { type: "boolean" },
                    message: "must be boolean",
                  };
                  if (vErrors === null) {
                    vErrors = [err142];
                  } else {
                    vErrors.push(err142);
                  }
                  errors++;
                }
              }
              if (data73.on_candidate_change !== undefined) {
                if (typeof data73.on_candidate_change !== "boolean") {
                  const err143 = {
                    instancePath: instancePath + "/value/on_candidate_change",
                    schemaPath: "#/oneOf/13/properties/value/properties/on_candidate_change/type",
                    keyword: "type",
                    params: { type: "boolean" },
                    message: "must be boolean",
                  };
                  if (vErrors === null) {
                    vErrors = [err143];
                  } else {
                    vErrors.push(err143);
                  }
                  errors++;
                }
              }
            } else {
              const err144 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/13/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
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
      } else if (tag0 === "providers.cli_update_cadence") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("providers.cli_update_cadence" !== data.key) {
              const err145 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/14/properties/key/const",
                keyword: "const",
                params: { allowedValue: "providers.cli_update_cadence" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err145];
              } else {
                vErrors.push(err145);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err146 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/14/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err146];
            } else {
              vErrors.push(err146);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data78 = data.value;
            if (typeof data78 === "string") {
              if (!pattern19.test(data78)) {
                const err147 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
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
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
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
        }
      } else if (tag0 === "contracts.supported_majors") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("contracts.supported_majors" !== data.key) {
              const err149 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/15/properties/key/const",
                keyword: "const",
                params: { allowedValue: "contracts.supported_majors" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err149];
              } else {
                vErrors.push(err149);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err150 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/15/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err150];
            } else {
              vErrors.push(err150);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data81 = data.value;
            if (!(typeof data81 == "number" && !(data81 % 1) && !isNaN(data81) && isFinite(data81))) {
              const err151 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/15/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err151];
              } else {
                vErrors.push(err151);
              }
              errors++;
            }
            if (typeof data81 == "number" && isFinite(data81)) {
              if (data81 > 9007199254740991 || isNaN(data81)) {
                const err152 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/15/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err152];
                } else {
                  vErrors.push(err152);
                }
                errors++;
              }
              if (data81 < 1 || isNaN(data81)) {
                const err153 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/15/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err153];
                } else {
                  vErrors.push(err153);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "machine.parallelism.max_sessions") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.parallelism.max_sessions" !== data.key) {
              const err154 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/16/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.parallelism.max_sessions" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err154];
              } else {
                vErrors.push(err154);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err155 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/16/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err155];
            } else {
              vErrors.push(err155);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data84 = data.value;
            if (!(typeof data84 == "number" && !(data84 % 1) && !isNaN(data84) && isFinite(data84))) {
              const err156 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/16/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err156];
              } else {
                vErrors.push(err156);
              }
              errors++;
            }
            if (typeof data84 == "number" && isFinite(data84)) {
              if (data84 > 9007199254740991 || isNaN(data84)) {
                const err157 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/16/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err157];
                } else {
                  vErrors.push(err157);
                }
                errors++;
              }
              if (data84 < 1 || isNaN(data84)) {
                const err158 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/16/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err158];
                } else {
                  vErrors.push(err158);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "machine.parallelism.provider.claude") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.parallelism.provider.claude" !== data.key) {
              const err159 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/17/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.parallelism.provider.claude" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err159];
              } else {
                vErrors.push(err159);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err160 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/17/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err160];
            } else {
              vErrors.push(err160);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data87 = data.value;
            if (!(typeof data87 == "number" && !(data87 % 1) && !isNaN(data87) && isFinite(data87))) {
              const err161 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/17/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err161];
              } else {
                vErrors.push(err161);
              }
              errors++;
            }
            if (typeof data87 == "number" && isFinite(data87)) {
              if (data87 > 9007199254740991 || isNaN(data87)) {
                const err162 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/17/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err162];
                } else {
                  vErrors.push(err162);
                }
                errors++;
              }
              if (data87 < 1 || isNaN(data87)) {
                const err163 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/17/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err163];
                } else {
                  vErrors.push(err163);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "machine.parallelism.provider.codex") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.parallelism.provider.codex" !== data.key) {
              const err164 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/18/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.parallelism.provider.codex" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err164];
              } else {
                vErrors.push(err164);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err165 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/18/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err165];
            } else {
              vErrors.push(err165);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data90 = data.value;
            if (!(typeof data90 == "number" && !(data90 % 1) && !isNaN(data90) && isFinite(data90))) {
              const err166 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/18/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err166];
              } else {
                vErrors.push(err166);
              }
              errors++;
            }
            if (typeof data90 == "number" && isFinite(data90)) {
              if (data90 > 9007199254740991 || isNaN(data90)) {
                const err167 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/18/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err167];
                } else {
                  vErrors.push(err167);
                }
                errors++;
              }
              if (data90 < 1 || isNaN(data90)) {
                const err168 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/18/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err168];
                } else {
                  vErrors.push(err168);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "machine.parallelism.provider.agy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.parallelism.provider.agy" !== data.key) {
              const err169 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/19/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.parallelism.provider.agy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err169];
              } else {
                vErrors.push(err169);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err170 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/19/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err170];
            } else {
              vErrors.push(err170);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data93 = data.value;
            if (!(typeof data93 == "number" && !(data93 % 1) && !isNaN(data93) && isFinite(data93))) {
              const err171 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/19/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err171];
              } else {
                vErrors.push(err171);
              }
              errors++;
            }
            if (typeof data93 == "number" && isFinite(data93)) {
              if (data93 > 9007199254740991 || isNaN(data93)) {
                const err172 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/19/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err172];
                } else {
                  vErrors.push(err172);
                }
                errors++;
              }
              if (data93 < 1 || isNaN(data93)) {
                const err173 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/19/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err173];
                } else {
                  vErrors.push(err173);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "machine.concurrency.communicator_reserve") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.concurrency.communicator_reserve" !== data.key) {
              const err174 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/20/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.concurrency.communicator_reserve" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err174];
              } else {
                vErrors.push(err174);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err175 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/20/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err175];
            } else {
              vErrors.push(err175);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data96 = data.value;
            if (!(typeof data96 == "number" && !(data96 % 1) && !isNaN(data96) && isFinite(data96))) {
              const err176 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/20/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err176];
              } else {
                vErrors.push(err176);
              }
              errors++;
            }
            if (typeof data96 == "number" && isFinite(data96)) {
              if (data96 > 9007199254740991 || isNaN(data96)) {
                const err177 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/20/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err177];
                } else {
                  vErrors.push(err177);
                }
                errors++;
              }
              if (data96 < 1 || isNaN(data96)) {
                const err178 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/20/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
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
      } else if (tag0 === "user.parallelism.global_max") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.parallelism.global_max" !== data.key) {
              const err179 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/21/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.parallelism.global_max" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err179];
              } else {
                vErrors.push(err179);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err180 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/21/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err180];
            } else {
              vErrors.push(err180);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data99 = data.value;
            if (!(typeof data99 == "number" && !(data99 % 1) && !isNaN(data99) && isFinite(data99))) {
              const err181 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/21/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err181];
              } else {
                vErrors.push(err181);
              }
              errors++;
            }
            if (typeof data99 == "number" && isFinite(data99)) {
              if (data99 > 9007199254740991 || isNaN(data99)) {
                const err182 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/21/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err182];
                } else {
                  vErrors.push(err182);
                }
                errors++;
              }
              if (data99 < 1 || isNaN(data99)) {
                const err183 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/21/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err183];
                } else {
                  vErrors.push(err183);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "project.parallelism.max_sessions") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.parallelism.max_sessions" !== data.key) {
              const err184 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/22/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.parallelism.max_sessions" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err184];
              } else {
                vErrors.push(err184);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err185 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/22/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err185];
            } else {
              vErrors.push(err185);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data102 = data.value;
            if (!(typeof data102 == "number" && !(data102 % 1) && !isNaN(data102) && isFinite(data102))) {
              const err186 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/22/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err186];
              } else {
                vErrors.push(err186);
              }
              errors++;
            }
            if (typeof data102 == "number" && isFinite(data102)) {
              if (data102 > 9007199254740991 || isNaN(data102)) {
                const err187 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/22/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err187];
                } else {
                  vErrors.push(err187);
                }
                errors++;
              }
              if (data102 < 1 || isNaN(data102)) {
                const err188 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/22/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err188];
                } else {
                  vErrors.push(err188);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "project.parallelism.per_item") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.parallelism.per_item" !== data.key) {
              const err189 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/23/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.parallelism.per_item" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err189];
              } else {
                vErrors.push(err189);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err190 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/23/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err190];
            } else {
              vErrors.push(err190);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data105 = data.value;
            if (!(typeof data105 == "number" && !(data105 % 1) && !isNaN(data105) && isFinite(data105))) {
              const err191 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/23/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err191];
              } else {
                vErrors.push(err191);
              }
              errors++;
            }
            if (typeof data105 == "number" && isFinite(data105)) {
              if (data105 > 9007199254740991 || isNaN(data105)) {
                const err192 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/23/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err192];
                } else {
                  vErrors.push(err192);
                }
                errors++;
              }
              if (data105 < 1 || isNaN(data105)) {
                const err193 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/23/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err193];
                } else {
                  vErrors.push(err193);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "leases.max_wait_hold") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("leases.max_wait_hold" !== data.key) {
              const err194 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/24/properties/key/const",
                keyword: "const",
                params: { allowedValue: "leases.max_wait_hold" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err194];
              } else {
                vErrors.push(err194);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err195 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/24/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err195];
            } else {
              vErrors.push(err195);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data108 = data.value;
            if (typeof data108 === "string") {
              if (!pattern19.test(data108)) {
                const err196 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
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
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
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
        }
      } else if (tag0 === "items.max_lineage_depth") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("items.max_lineage_depth" !== data.key) {
              const err198 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/25/properties/key/const",
                keyword: "const",
                params: { allowedValue: "items.max_lineage_depth" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err198];
              } else {
                vErrors.push(err198);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err199 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/25/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err199];
            } else {
              vErrors.push(err199);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data111 = data.value;
            if (!(typeof data111 == "number" && !(data111 % 1) && !isNaN(data111) && isFinite(data111))) {
              const err200 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/25/properties/value/type",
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
            if (typeof data111 == "number" && isFinite(data111)) {
              if (data111 > 9007199254740991 || isNaN(data111)) {
                const err201 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/25/properties/value/maximum",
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
              if (data111 < 1 || isNaN(data111)) {
                const err202 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/25/properties/value/minimum",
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
        }
      } else if (tag0 === "work_type.{id}.loop_caps.{edge}") {
        const _errs196 = errors;
        let valid87 = false;
        let passing3 = null;
        const _errs197 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err203 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/26/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err203];
            } else {
              vErrors.push(err203);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data113 = data.value;
            if (data113 && typeof data113 == "object" && !Array.isArray(data113)) {
              for (const key12 in data113) {
                if (!pattern21.test(key12)) {
                  const err204 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/26/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key12 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err204];
                  } else {
                    vErrors.push(err204);
                  }
                  errors++;
                }
              }
              for (const key13 in data113) {
                if (pattern21.test(key13)) {
                  let data114 = data113[key13];
                  if (!(typeof data114 == "number" && !(data114 % 1) && !isNaN(data114) && isFinite(data114))) {
                    const err205 = {
                      instancePath: instancePath + "/value/" + key13.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/26/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err205];
                    } else {
                      vErrors.push(err205);
                    }
                    errors++;
                  }
                  if (typeof data114 == "number" && isFinite(data114)) {
                    if (data114 > 9007199254740991 || isNaN(data114)) {
                      const err206 = {
                        instancePath: instancePath + "/value/" + key13.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/26/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err206];
                      } else {
                        vErrors.push(err206);
                      }
                      errors++;
                    }
                    if (data114 < 1 || isNaN(data114)) {
                      const err207 = {
                        instancePath: instancePath + "/value/" + key13.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/26/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err207];
                      } else {
                        vErrors.push(err207);
                      }
                      errors++;
                    }
                  }
                }
              }
            } else {
              const err208 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/26/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err208];
              } else {
                vErrors.push(err208);
              }
              errors++;
            }
          }
        }
        var _valid3 = _errs197 === errors;
        if (_valid3) {
          valid87 = true;
          passing3 = 0;
          var props3 = {};
          props3.member = true;
          props3.value = true;
        }
        const _errs203 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err209 = {
              instancePath,
              schemaPath: "#/oneOf/26/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err209];
            } else {
              vErrors.push(err209);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data115 = data.member;
            if (typeof data115 === "string") {
              if (!pattern21.test(data115)) {
                const err210 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/26/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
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
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/26/oneOf/1/properties/member/type",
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
          if (data.value !== undefined) {
            let data116 = data.value;
            if (!(typeof data116 == "number" && !(data116 % 1) && !isNaN(data116) && isFinite(data116))) {
              const err212 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/26/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err212];
              } else {
                vErrors.push(err212);
              }
              errors++;
            }
            if (typeof data116 == "number" && isFinite(data116)) {
              if (data116 > 9007199254740991 || isNaN(data116)) {
                const err213 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/26/oneOf/1/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err213];
                } else {
                  vErrors.push(err213);
                }
                errors++;
              }
              if (data116 < 1 || isNaN(data116)) {
                const err214 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/26/oneOf/1/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err214];
                } else {
                  vErrors.push(err214);
                }
                errors++;
              }
            }
          }
        }
        var _valid3 = _errs203 === errors;
        if (_valid3 && valid87) {
          valid87 = false;
          passing3 = [passing3, 1];
        } else {
          if (_valid3) {
            valid87 = true;
            passing3 = 1;
            if (props3 !== true) {
              props3 = props3 || {};
              props3.member = true;
              props3.value = true;
            }
          }
        }
        if (!valid87) {
          const err215 = {
            instancePath,
            schemaPath: "#/oneOf/26/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing3 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err215];
          } else {
            vErrors.push(err215);
          }
          errors++;
        } else {
          errors = _errs196;
          if (vErrors !== null) {
            if (_errs196) {
              vErrors.length = _errs196;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props3 !== true) {
            props3 = props3 || {};
            props3.key = true;
          }
          if (data.key !== undefined) {
            if ("work_type.{id}.loop_caps.{edge}" !== data.key) {
              const err216 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/26/properties/key/const",
                keyword: "const",
                params: { allowedValue: "work_type.{id}.loop_caps.{edge}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err216];
              } else {
                vErrors.push(err216);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "limits.max_transitions") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("limits.max_transitions" !== data.key) {
              const err217 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/27/properties/key/const",
                keyword: "const",
                params: { allowedValue: "limits.max_transitions" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err217];
              } else {
                vErrors.push(err217);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err218 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/27/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err218];
            } else {
              vErrors.push(err218);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data120 = data.value;
            if (!(typeof data120 == "number" && !(data120 % 1) && !isNaN(data120) && isFinite(data120))) {
              const err219 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/27/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err219];
              } else {
                vErrors.push(err219);
              }
              errors++;
            }
            if (typeof data120 == "number" && isFinite(data120)) {
              if (data120 > 9007199254740991 || isNaN(data120)) {
                const err220 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/27/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err220];
                } else {
                  vErrors.push(err220);
                }
                errors++;
              }
              if (data120 < 1 || isNaN(data120)) {
                const err221 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/27/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err221];
                } else {
                  vErrors.push(err221);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "poc.box_action") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("poc.box_action" !== data.key) {
              const err222 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/28/properties/key/const",
                keyword: "const",
                params: { allowedValue: "poc.box_action" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err222];
              } else {
                vErrors.push(err222);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err223 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/28/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data123 = data.value;
            if (typeof data123 !== "string") {
              const err224 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/28/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err224];
              } else {
                vErrors.push(err224);
              }
              errors++;
            }
            if (!(data123 === "checkin" || data123 === "stop" || data123 === "warn")) {
              const err225 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/28/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[28].properties.value.enum },
                message: "must be equal to one of the allowed values",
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
      } else if (tag0 === "poc.time_box") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("poc.time_box" !== data.key) {
              const err226 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/29/properties/key/const",
                keyword: "const",
                params: { allowedValue: "poc.time_box" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err226];
              } else {
                vErrors.push(err226);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err227 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/29/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err227];
            } else {
              vErrors.push(err227);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data126 = data.value;
            if (typeof data126 === "string") {
              if (!pattern19.test(data126)) {
                const err228 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err228];
                } else {
                  vErrors.push(err228);
                }
                errors++;
              }
            } else {
              const err229 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err229];
              } else {
                vErrors.push(err229);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "bug.needs_info.auto_close_after") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("bug.needs_info.auto_close_after" !== data.key) {
              const err230 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/30/properties/key/const",
                keyword: "const",
                params: { allowedValue: "bug.needs_info.auto_close_after" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err230];
              } else {
                vErrors.push(err230);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err231 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/30/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err231];
            } else {
              vErrors.push(err231);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data129 = data.value;
            if (typeof data129 === "string") {
              if (!pattern25.test(data129)) {
                const err232 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/30/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
                  message: 'must match pattern "' + "^(off|[0-9]+(ms|s|m|h|d|mo))$" + '"',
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
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/30/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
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
      } else if (tag0 === "intake.self_improvement.enabled") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("intake.self_improvement.enabled" !== data.key) {
              const err234 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/31/properties/key/const",
                keyword: "const",
                params: { allowedValue: "intake.self_improvement.enabled" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err234];
              } else {
                vErrors.push(err234);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err235 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/31/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err235];
            } else {
              vErrors.push(err235);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err236 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/31/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err236];
              } else {
                vErrors.push(err236);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.intake.untrusted_comments") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.intake.untrusted_comments" !== data.key) {
              const err237 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/32/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.intake.untrusted_comments" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err237];
              } else {
                vErrors.push(err237);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err238 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/32/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err238];
            } else {
              vErrors.push(err238);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data135 = data.value;
            if (typeof data135 !== "string") {
              const err239 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/32/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err239];
              } else {
                vErrors.push(err239);
              }
              errors++;
            }
            if (!(data135 === "quote_as_data" || data135 === "ignore")) {
              const err240 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/32/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[32].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err240];
              } else {
                vErrors.push(err240);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.missing_credential.route") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.missing_credential.route" !== data.key) {
              const err241 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/33/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.missing_credential.route" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err241];
              } else {
                vErrors.push(err241);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err242 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/33/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err242];
            } else {
              vErrors.push(err242);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data138 = data.value;
            if (typeof data138 !== "string") {
              const err243 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/33/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err243];
              } else {
                vErrors.push(err243);
              }
              errors++;
            }
            if (!(data138 === "human_step" || data138 === "request_credential")) {
              const err244 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/33/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[33].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err244];
              } else {
                vErrors.push(err244);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.release.on_partial") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.release.on_partial" !== data.key) {
              const err245 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/34/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.release.on_partial" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err245];
              } else {
                vErrors.push(err245);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err246 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/34/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err246];
            } else {
              vErrors.push(err246);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data141 = data.value;
            if (typeof data141 !== "string") {
              const err247 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/34/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err247];
              } else {
                vErrors.push(err247);
              }
              errors++;
            }
            if (!(data141 === "complete_forward" || data141 === "compensate")) {
              const err248 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/34/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[34].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err248];
              } else {
                vErrors.push(err248);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.incident.auto_rollback") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.incident.auto_rollback" !== data.key) {
              const err249 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/35/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.incident.auto_rollback" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err249];
              } else {
                vErrors.push(err249);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err250 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/35/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err250];
            } else {
              vErrors.push(err250);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err251 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/35/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err251];
              } else {
                vErrors.push(err251);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "run.turns_per_history") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("run.turns_per_history" !== data.key) {
              const err252 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/36/properties/key/const",
                keyword: "const",
                params: { allowedValue: "run.turns_per_history" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err252];
              } else {
                vErrors.push(err252);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err253 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/36/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err253];
            } else {
              vErrors.push(err253);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data147 = data.value;
            if (!(typeof data147 == "number" && !(data147 % 1) && !isNaN(data147) && isFinite(data147))) {
              const err254 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/36/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err254];
              } else {
                vErrors.push(err254);
              }
              errors++;
            }
            if (typeof data147 == "number" && isFinite(data147)) {
              if (data147 > 9007199254740991 || isNaN(data147)) {
                const err255 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/36/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err255];
                } else {
                  vErrors.push(err255);
                }
                errors++;
              }
              if (data147 < 1 || isNaN(data147)) {
                const err256 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/36/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err256];
                } else {
                  vErrors.push(err256);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "run.idle_sandbox_ttl") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("run.idle_sandbox_ttl" !== data.key) {
              const err257 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/37/properties/key/const",
                keyword: "const",
                params: { allowedValue: "run.idle_sandbox_ttl" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err257];
              } else {
                vErrors.push(err257);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err258 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/37/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err258];
            } else {
              vErrors.push(err258);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data150 = data.value;
            if (typeof data150 === "string") {
              if (!pattern19.test(data150)) {
                const err259 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err259];
                } else {
                  vErrors.push(err259);
                }
                errors++;
              }
            } else {
              const err260 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err260];
              } else {
                vErrors.push(err260);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "run.max_recoveries") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("run.max_recoveries" !== data.key) {
              const err261 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/38/properties/key/const",
                keyword: "const",
                params: { allowedValue: "run.max_recoveries" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err261];
              } else {
                vErrors.push(err261);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err262 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/38/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err262];
            } else {
              vErrors.push(err262);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data153 = data.value;
            if (!(typeof data153 == "number" && !(data153 % 1) && !isNaN(data153) && isFinite(data153))) {
              const err263 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/38/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err263];
              } else {
                vErrors.push(err263);
              }
              errors++;
            }
            if (typeof data153 == "number" && isFinite(data153)) {
              if (data153 > 9007199254740991 || isNaN(data153)) {
                const err264 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/38/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err264];
                } else {
                  vErrors.push(err264);
                }
                errors++;
              }
              if (data153 < 0 || isNaN(data153)) {
                const err265 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/38/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err265];
                } else {
                  vErrors.push(err265);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "run.on_backbone_unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("run.on_backbone_unavailable" !== data.key) {
              const err266 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/39/properties/key/const",
                keyword: "const",
                params: { allowedValue: "run.on_backbone_unavailable" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err266];
              } else {
                vErrors.push(err266);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err267 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/39/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err267];
            } else {
              vErrors.push(err267);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data156 = data.value;
            if (typeof data156 !== "string") {
              const err268 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/39/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err268];
              } else {
                vErrors.push(err268);
              }
              errors++;
            }
            if (!(data156 === "continue_turn" || data156 === "pause_turn")) {
              const err269 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/39/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[39].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err269];
              } else {
                vErrors.push(err269);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "item.history_soft_limit") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("item.history_soft_limit" !== data.key) {
              const err270 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/40/properties/key/const",
                keyword: "const",
                params: { allowedValue: "item.history_soft_limit" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err270];
              } else {
                vErrors.push(err270);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err271 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/40/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err271];
            } else {
              vErrors.push(err271);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data159 = data.value;
            if (!(typeof data159 == "number" && !(data159 % 1) && !isNaN(data159) && isFinite(data159))) {
              const err272 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/40/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err272];
              } else {
                vErrors.push(err272);
              }
              errors++;
            }
            if (typeof data159 == "number" && isFinite(data159)) {
              if (data159 > 9007199254740991 || isNaN(data159)) {
                const err273 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/40/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err273];
                } else {
                  vErrors.push(err273);
                }
                errors++;
              }
              if (data159 < 1 || isNaN(data159)) {
                const err274 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/40/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err274];
                } else {
                  vErrors.push(err274);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "pack.runs.resume_policy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("pack.runs.resume_policy" !== data.key) {
              const err275 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/41/properties/key/const",
                keyword: "const",
                params: { allowedValue: "pack.runs.resume_policy" },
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
          if (data.member !== undefined) {
            const err276 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/41/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err276];
            } else {
              vErrors.push(err276);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data162 = data.value;
            if (typeof data162 !== "string") {
              const err277 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/41/properties/value/type",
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
            if (!(data162 === "resume_same_session" || data162 === "fresh_from_ledger")) {
              const err278 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/41/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[41].properties.value.enum },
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
        }
      } else if (tag0 === "channel.delivery") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("channel.delivery" !== data.key) {
              const err279 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/42/properties/key/const",
                keyword: "const",
                params: { allowedValue: "channel.delivery" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err279];
              } else {
                vErrors.push(err279);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err280 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/42/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err280];
            } else {
              vErrors.push(err280);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data165 = data.value;
            if (typeof data165 !== "string") {
              const err281 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/42/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err281];
              } else {
                vErrors.push(err281);
              }
              errors++;
            }
            if (!(data165 === "turn_boundary")) {
              const err282 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/42/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[42].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err282];
              } else {
                vErrors.push(err282);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "redirect_on_dead_addressee") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("redirect_on_dead_addressee" !== data.key) {
              const err283 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/43/properties/key/const",
                keyword: "const",
                params: { allowedValue: "redirect_on_dead_addressee" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err283];
              } else {
                vErrors.push(err283);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err284 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/43/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err284];
            } else {
              vErrors.push(err284);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data168 = data.value;
            if (typeof data168 !== "string") {
              const err285 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/43/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err285];
              } else {
                vErrors.push(err285);
              }
              errors++;
            }
            if (!(data168 === "role" || data168 === "hold" || data168 === "bounce")) {
              const err286 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/43/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[43].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err286];
              } else {
                vErrors.push(err286);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "channel.ask_deadline") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("channel.ask_deadline" !== data.key) {
              const err287 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/44/properties/key/const",
                keyword: "const",
                params: { allowedValue: "channel.ask_deadline" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err287];
              } else {
                vErrors.push(err287);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err288 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/44/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err288];
            } else {
              vErrors.push(err288);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data171 = data.value;
            if (typeof data171 === "string") {
              if (!pattern19.test(data171)) {
                const err289 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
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
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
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
      } else if (tag0 === "channel.spawn_on_ask") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("channel.spawn_on_ask" !== data.key) {
              const err291 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/45/properties/key/const",
                keyword: "const",
                params: { allowedValue: "channel.spawn_on_ask" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err291];
              } else {
                vErrors.push(err291);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err292 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/45/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err292];
            } else {
              vErrors.push(err292);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data174 = data.value;
            if (Array.isArray(data174)) {
              const len4 = data174.length;
              for (let i6 = 0; i6 < len4; i6++) {
                let data175 = data174[i6];
                if (typeof data175 === "string") {
                  if (!pattern18.test(data175)) {
                    const err293 = {
                      instancePath: instancePath + "/value/" + i6,
                      schemaPath: "#/oneOf/45/properties/value/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err293];
                    } else {
                      vErrors.push(err293);
                    }
                    errors++;
                  }
                } else {
                  const err294 = {
                    instancePath: instancePath + "/value/" + i6,
                    schemaPath: "#/oneOf/45/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err294];
                  } else {
                    vErrors.push(err294);
                  }
                  errors++;
                }
              }
              let i7 = data174.length;
              let j2;
              if (i7 > 1) {
                const indices1 = {};
                for (; i7--; ) {
                  let item1 = data174[i7];
                  if (typeof item1 !== "string") {
                    continue;
                  }
                  if (typeof indices1[item1] == "number") {
                    j2 = indices1[item1];
                    const err295 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/45/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i7, j: j2 },
                      message: "must NOT have duplicate items (items ## " + j2 + " and " + i7 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err295];
                    } else {
                      vErrors.push(err295);
                    }
                    errors++;
                    break;
                  }
                  indices1[item1] = i7;
                }
              }
            } else {
              const err296 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/45/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err296];
              } else {
                vErrors.push(err296);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.channel.steer_from_roles") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.channel.steer_from_roles" !== data.key) {
              const err297 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/46/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.channel.steer_from_roles" },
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
          if (data.member !== undefined) {
            const err298 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/46/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err298];
            } else {
              vErrors.push(err298);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data178 = data.value;
            if (Array.isArray(data178)) {
              const len5 = data178.length;
              for (let i8 = 0; i8 < len5; i8++) {
                let data179 = data178[i8];
                if (typeof data179 === "string") {
                  if (!pattern18.test(data179)) {
                    const err299 = {
                      instancePath: instancePath + "/value/" + i8,
                      schemaPath: "#/oneOf/46/properties/value/items/pattern",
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
                    instancePath: instancePath + "/value/" + i8,
                    schemaPath: "#/oneOf/46/properties/value/items/type",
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
              let i9 = data178.length;
              let j3;
              if (i9 > 1) {
                const indices2 = {};
                for (; i9--; ) {
                  let item2 = data178[i9];
                  if (typeof item2 !== "string") {
                    continue;
                  }
                  if (typeof indices2[item2] == "number") {
                    j3 = indices2[item2];
                    const err301 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/46/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i9, j: j3 },
                      message: "must NOT have duplicate items (items ## " + j3 + " and " + i9 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err301];
                    } else {
                      vErrors.push(err301);
                    }
                    errors++;
                    break;
                  }
                  indices2[item2] = i9;
                }
              }
            } else {
              const err302 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/46/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err302];
              } else {
                vErrors.push(err302);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.steer.verify") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.steer.verify" !== data.key) {
              const err303 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/47/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.steer.verify" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err303];
              } else {
                vErrors.push(err303);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err304 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/47/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err304];
            } else {
              vErrors.push(err304);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data182 = data.value;
            if (typeof data182 !== "string") {
              const err305 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/47/properties/value/type",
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
            if (!(data182 === "off" || data182 === "on")) {
              const err306 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/47/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[47].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err306];
              } else {
                vErrors.push(err306);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.steer.on_violation") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.steer.on_violation" !== data.key) {
              const err307 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/48/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.steer.on_violation" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err307];
              } else {
                vErrors.push(err307);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err308 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/48/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err308];
            } else {
              vErrors.push(err308);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data185 = data.value;
            if (typeof data185 !== "string") {
              const err309 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/48/properties/value/type",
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
            if (!(data185 === "pause_and_ask" || data185 === "urgent_stop")) {
              const err310 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/48/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[48].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err310];
              } else {
                vErrors.push(err310);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.attach.default_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.attach.default_mode" !== data.key) {
              const err311 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/49/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.attach.default_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err311];
              } else {
                vErrors.push(err311);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err312 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/49/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err312];
            } else {
              vErrors.push(err312);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data188 = data.value;
            if (typeof data188 !== "string") {
              const err313 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/49/properties/value/type",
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
            if (!(data188 === "read_only" || data188 === "interactive")) {
              const err314 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/49/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[49].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err314];
              } else {
                vErrors.push(err314);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.attach.interactive_allowed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.attach.interactive_allowed" !== data.key) {
              const err315 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/50/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.attach.interactive_allowed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err315];
              } else {
                vErrors.push(err315);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err316 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/50/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err316];
            } else {
              vErrors.push(err316);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err317 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/50/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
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
      } else if (tag0 === "machine.attach.transport") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.attach.transport" !== data.key) {
              const err318 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/51/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.attach.transport" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err318];
              } else {
                vErrors.push(err318);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err319 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/51/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err319];
            } else {
              vErrors.push(err319);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data194 = data.value;
            if (typeof data194 !== "string") {
              const err320 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/51/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err320];
              } else {
                vErrors.push(err320);
              }
              errors++;
            }
            if (!(data194 === "local" || data194 === "ssh_tailscale")) {
              const err321 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/51/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[51].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err321];
              } else {
                vErrors.push(err321);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.communication.steer_confirm") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("user.communication.steer_confirm" !== data.key) {
              const err322 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/52/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.communication.steer_confirm" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err322];
              } else {
                vErrors.push(err322);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err323 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/52/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err323];
            } else {
              vErrors.push(err323);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data197 = data.value;
            if (typeof data197 !== "string") {
              const err324 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/52/properties/value/type",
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
            if (!(data197 === "always" || data197 === "if_ambiguous")) {
              const err325 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/52/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[52].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err325];
              } else {
                vErrors.push(err325);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "communicator.live_checkin") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("communicator.live_checkin" !== data.key) {
              const err326 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/53/properties/key/const",
                keyword: "const",
                params: { allowedValue: "communicator.live_checkin" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err326];
              } else {
                vErrors.push(err326);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err327 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/53/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err327];
            } else {
              vErrors.push(err327);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data200 = data.value;
            if (typeof data200 !== "string") {
              const err328 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/53/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err328];
              } else {
                vErrors.push(err328);
              }
              errors++;
            }
            if (!(data200 === "on" || data200 === "off")) {
              const err329 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/53/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[53].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err329];
              } else {
                vErrors.push(err329);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "spend.warn_thresholds") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("spend.warn_thresholds" !== data.key) {
              const err330 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/54/properties/key/const",
                keyword: "const",
                params: { allowedValue: "spend.warn_thresholds" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err330];
              } else {
                vErrors.push(err330);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err331 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/54/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err331];
            } else {
              vErrors.push(err331);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data203 = data.value;
            if (Array.isArray(data203)) {
              const len6 = data203.length;
              for (let i10 = 0; i10 < len6; i10++) {
                let data204 = data203[i10];
                if (typeof data204 == "number" && isFinite(data204)) {
                  if (data204 < 0 || isNaN(data204)) {
                    const err332 = {
                      instancePath: instancePath + "/value/" + i10,
                      schemaPath: "#/oneOf/54/properties/value/items/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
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
                    instancePath: instancePath + "/value/" + i10,
                    schemaPath: "#/oneOf/54/properties/value/items/type",
                    keyword: "type",
                    params: { type: "number" },
                    message: "must be number",
                  };
                  if (vErrors === null) {
                    vErrors = [err333];
                  } else {
                    vErrors.push(err333);
                  }
                  errors++;
                }
              }
            } else {
              const err334 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/54/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err334];
              } else {
                vErrors.push(err334);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "spend.hard_cap") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("spend.hard_cap" !== data.key) {
              const err335 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/55/properties/key/const",
                keyword: "const",
                params: { allowedValue: "spend.hard_cap" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err335];
              } else {
                vErrors.push(err335);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err336 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/55/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err336];
            } else {
              vErrors.push(err336);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data207 = data.value;
            if (data207 && typeof data207 == "object" && !Array.isArray(data207)) {
              const tag1 = data207.variant;
              if (typeof tag1 == "string") {
                if (tag1 === "off") {
                  if (data207 && typeof data207 == "object" && !Array.isArray(data207)) {
                    if (data207.variant === undefined) {
                      const err337 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/55/properties/value/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err337];
                      } else {
                        vErrors.push(err337);
                      }
                      errors++;
                    }
                    for (const key14 in data207) {
                      if (!(key14 === "variant")) {
                        const err338 = {
                          instancePath: instancePath + "/value",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/0/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key14 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err338];
                        } else {
                          vErrors.push(err338);
                        }
                        errors++;
                      }
                    }
                    if (data207.variant !== undefined) {
                      if ("off" !== data207.variant) {
                        const err339 = {
                          instancePath: instancePath + "/value/variant",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "off" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err339];
                        } else {
                          vErrors.push(err339);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err340 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/55/properties/value/oneOf/0/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err340];
                    } else {
                      vErrors.push(err340);
                    }
                    errors++;
                  }
                  var props4 = true;
                } else if (tag1 === "money") {
                  if (data207 && typeof data207 == "object" && !Array.isArray(data207)) {
                    if (data207.variant === undefined) {
                      const err341 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/55/properties/value/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err341];
                      } else {
                        vErrors.push(err341);
                      }
                      errors++;
                    }
                    if (data207.limit === undefined) {
                      const err342 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/55/properties/value/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "limit" },
                        message: "must have required property '" + "limit" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err342];
                      } else {
                        vErrors.push(err342);
                      }
                      errors++;
                    }
                    for (const key15 in data207) {
                      if (!(key15 === "variant" || key15 === "limit")) {
                        const err343 = {
                          instancePath: instancePath + "/value",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key15 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err343];
                        } else {
                          vErrors.push(err343);
                        }
                        errors++;
                      }
                    }
                    if (data207.variant !== undefined) {
                      if ("money" !== data207.variant) {
                        const err344 = {
                          instancePath: instancePath + "/value/variant",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "money" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err344];
                        } else {
                          vErrors.push(err344);
                        }
                        errors++;
                      }
                    }
                    if (data207.limit !== undefined) {
                      let data210 = data207.limit;
                      if (data210 && typeof data210 == "object" && !Array.isArray(data210)) {
                        if (data210.amount === undefined) {
                          const err345 = {
                            instancePath: instancePath + "/value/limit",
                            schemaPath: "urn:factory:common:Money:1/required",
                            keyword: "required",
                            params: { missingProperty: "amount" },
                            message: "must have required property '" + "amount" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err345];
                          } else {
                            vErrors.push(err345);
                          }
                          errors++;
                        }
                        if (data210.currency === undefined) {
                          const err346 = {
                            instancePath: instancePath + "/value/limit",
                            schemaPath: "urn:factory:common:Money:1/required",
                            keyword: "required",
                            params: { missingProperty: "currency" },
                            message: "must have required property '" + "currency" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err346];
                          } else {
                            vErrors.push(err346);
                          }
                          errors++;
                        }
                        for (const key16 in data210) {
                          if (!(key16 === "amount" || key16 === "currency")) {
                            const err347 = {
                              instancePath: instancePath + "/value/limit",
                              schemaPath: "urn:factory:common:Money:1/additionalProperties",
                              keyword: "additionalProperties",
                              params: { additionalProperty: key16 },
                              message: "must NOT have additional properties",
                            };
                            if (vErrors === null) {
                              vErrors = [err347];
                            } else {
                              vErrors.push(err347);
                            }
                            errors++;
                          }
                        }
                        if (data210.amount !== undefined) {
                          let data211 = data210.amount;
                          if (typeof data211 === "string") {
                            if (!pattern30.test(data211)) {
                              const err348 = {
                                instancePath: instancePath + "/value/limit/amount",
                                schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                                keyword: "pattern",
                                params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                                message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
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
                              instancePath: instancePath + "/value/limit/amount",
                              schemaPath: "urn:factory:common:Money:1/properties/amount/type",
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
                        if (data210.currency !== undefined) {
                          let data212 = data210.currency;
                          if (typeof data212 === "string") {
                            if (func3(data212) < 1) {
                              const err350 = {
                                instancePath: instancePath + "/value/limit/currency",
                                schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
                                keyword: "minLength",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err350];
                              } else {
                                vErrors.push(err350);
                              }
                              errors++;
                            }
                          } else {
                            const err351 = {
                              instancePath: instancePath + "/value/limit/currency",
                              schemaPath: "urn:factory:common:Money:1/properties/currency/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err351];
                            } else {
                              vErrors.push(err351);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err352 = {
                          instancePath: instancePath + "/value/limit",
                          schemaPath: "urn:factory:common:Money:1/type",
                          keyword: "type",
                          params: { type: "object" },
                          message: "must be object",
                        };
                        if (vErrors === null) {
                          vErrors = [err352];
                        } else {
                          vErrors.push(err352);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err353 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/55/properties/value/oneOf/1/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err353];
                    } else {
                      vErrors.push(err353);
                    }
                    errors++;
                  }
                  if (props4 !== true) {
                    props4 = true;
                  }
                } else if (tag1 === "tokens") {
                  if (data207 && typeof data207 == "object" && !Array.isArray(data207)) {
                    if (data207.variant === undefined) {
                      const err354 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/55/properties/value/oneOf/2/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err354];
                      } else {
                        vErrors.push(err354);
                      }
                      errors++;
                    }
                    if (data207.limit === undefined) {
                      const err355 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/55/properties/value/oneOf/2/required",
                        keyword: "required",
                        params: { missingProperty: "limit" },
                        message: "must have required property '" + "limit" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err355];
                      } else {
                        vErrors.push(err355);
                      }
                      errors++;
                    }
                    for (const key17 in data207) {
                      if (!(key17 === "variant" || key17 === "limit")) {
                        const err356 = {
                          instancePath: instancePath + "/value",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/2/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key17 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err356];
                        } else {
                          vErrors.push(err356);
                        }
                        errors++;
                      }
                    }
                    if (data207.variant !== undefined) {
                      if ("tokens" !== data207.variant) {
                        const err357 = {
                          instancePath: instancePath + "/value/variant",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/2/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "tokens" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err357];
                        } else {
                          vErrors.push(err357);
                        }
                        errors++;
                      }
                    }
                    if (data207.limit !== undefined) {
                      let data214 = data207.limit;
                      if (!(typeof data214 == "number" && !(data214 % 1) && !isNaN(data214) && isFinite(data214))) {
                        const err358 = {
                          instancePath: instancePath + "/value/limit",
                          schemaPath: "#/oneOf/55/properties/value/oneOf/2/properties/limit/type",
                          keyword: "type",
                          params: { type: "integer" },
                          message: "must be integer",
                        };
                        if (vErrors === null) {
                          vErrors = [err358];
                        } else {
                          vErrors.push(err358);
                        }
                        errors++;
                      }
                      if (typeof data214 == "number" && isFinite(data214)) {
                        if (data214 > 9007199254740991 || isNaN(data214)) {
                          const err359 = {
                            instancePath: instancePath + "/value/limit",
                            schemaPath: "#/oneOf/55/properties/value/oneOf/2/properties/limit/maximum",
                            keyword: "maximum",
                            params: { comparison: "<=", limit: 9007199254740991 },
                            message: "must be <= 9007199254740991",
                          };
                          if (vErrors === null) {
                            vErrors = [err359];
                          } else {
                            vErrors.push(err359);
                          }
                          errors++;
                        }
                        if (data214 < 1 || isNaN(data214)) {
                          const err360 = {
                            instancePath: instancePath + "/value/limit",
                            schemaPath: "#/oneOf/55/properties/value/oneOf/2/properties/limit/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
                          };
                          if (vErrors === null) {
                            vErrors = [err360];
                          } else {
                            vErrors.push(err360);
                          }
                          errors++;
                        }
                      }
                    }
                  } else {
                    const err361 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/55/properties/value/oneOf/2/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err361];
                    } else {
                      vErrors.push(err361);
                    }
                    errors++;
                  }
                  if (props4 !== true) {
                    props4 = true;
                  }
                } else {
                  const err362 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/55/properties/value/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag1 },
                    message: 'value of tag "variant" must be in oneOf',
                  };
                  if (vErrors === null) {
                    vErrors = [err362];
                  } else {
                    vErrors.push(err362);
                  }
                  errors++;
                }
              } else {
                const err363 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/55/properties/value/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag1 },
                  message: 'tag "variant" must be string',
                };
                if (vErrors === null) {
                  vErrors = [err363];
                } else {
                  vErrors.push(err363);
                }
                errors++;
              }
            } else {
              const err364 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/55/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err364];
              } else {
                vErrors.push(err364);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "session.skills") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("session.skills" !== data.key) {
              const err365 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/56/properties/key/const",
                keyword: "const",
                params: { allowedValue: "session.skills" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err365];
              } else {
                vErrors.push(err365);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err366 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/56/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err366];
            } else {
              vErrors.push(err366);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data217 = data.value;
            if (Array.isArray(data217)) {
              const len7 = data217.length;
              for (let i11 = 0; i11 < len7; i11++) {
                let data218 = data217[i11];
                if (typeof data218 === "string") {
                  if (!pattern4.test(data218)) {
                    const err367 = {
                      instancePath: instancePath + "/value/" + i11,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err367];
                    } else {
                      vErrors.push(err367);
                    }
                    errors++;
                  }
                } else {
                  const err368 = {
                    instancePath: instancePath + "/value/" + i11,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err368];
                  } else {
                    vErrors.push(err368);
                  }
                  errors++;
                }
              }
              let i12 = data217.length;
              let j4;
              if (i12 > 1) {
                outer1: for (; i12--; ) {
                  for (j4 = i12; j4--; ) {
                    if (func0(data217[i12], data217[j4])) {
                      const err369 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/56/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i12, j: j4 },
                        message: "must NOT have duplicate items (items ## " + j4 + " and " + i12 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err369];
                      } else {
                        vErrors.push(err369);
                      }
                      errors++;
                      break outer1;
                    }
                  }
                }
              }
            } else {
              const err370 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/56/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err370];
              } else {
                vErrors.push(err370);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "session.tools") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("session.tools" !== data.key) {
              const err371 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/57/properties/key/const",
                keyword: "const",
                params: { allowedValue: "session.tools" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err371];
              } else {
                vErrors.push(err371);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err372 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/57/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err372];
            } else {
              vErrors.push(err372);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data221 = data.value;
            if (Array.isArray(data221)) {
              const len8 = data221.length;
              for (let i13 = 0; i13 < len8; i13++) {
                let data222 = data221[i13];
                if (typeof data222 === "string") {
                  if (!pattern32.test(data222)) {
                    const err373 = {
                      instancePath: instancePath + "/value/" + i13,
                      schemaPath: "#/oneOf/57/properties/value/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err373];
                    } else {
                      vErrors.push(err373);
                    }
                    errors++;
                  }
                } else {
                  const err374 = {
                    instancePath: instancePath + "/value/" + i13,
                    schemaPath: "#/oneOf/57/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err374];
                  } else {
                    vErrors.push(err374);
                  }
                  errors++;
                }
              }
              let i14 = data221.length;
              let j5;
              if (i14 > 1) {
                const indices3 = {};
                for (; i14--; ) {
                  let item3 = data221[i14];
                  if (typeof item3 !== "string") {
                    continue;
                  }
                  if (typeof indices3[item3] == "number") {
                    j5 = indices3[item3];
                    const err375 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/57/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i14, j: j5 },
                      message: "must NOT have duplicate items (items ## " + j5 + " and " + i14 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err375];
                    } else {
                      vErrors.push(err375);
                    }
                    errors++;
                    break;
                  }
                  indices3[item3] = i14;
                }
              }
            } else {
              const err376 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/57/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err376];
              } else {
                vErrors.push(err376);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "check_in.triggers") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("check_in.triggers" !== data.key) {
              const err377 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/58/properties/key/const",
                keyword: "const",
                params: { allowedValue: "check_in.triggers" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err377];
              } else {
                vErrors.push(err377);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err378 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/58/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err378];
            } else {
              vErrors.push(err378);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data225 = data.value;
            if (data225 && typeof data225 == "object" && !Array.isArray(data225)) {
              if (data225.every_turns === undefined) {
                const err379 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/58/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "every_turns" },
                  message: "must have required property '" + "every_turns" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err379];
                } else {
                  vErrors.push(err379);
                }
                errors++;
              }
              if (data225.every_minutes === undefined) {
                const err380 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/58/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "every_minutes" },
                  message: "must have required property '" + "every_minutes" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err380];
                } else {
                  vErrors.push(err380);
                }
                errors++;
              }
              if (data225.same_failure_repeats === undefined) {
                const err381 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/58/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "same_failure_repeats" },
                  message: "must have required property '" + "same_failure_repeats" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err381];
                } else {
                  vErrors.push(err381);
                }
                errors++;
              }
              if (data225.spend_fraction === undefined) {
                const err382 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/58/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "spend_fraction" },
                  message: "must have required property '" + "spend_fraction" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err382];
                } else {
                  vErrors.push(err382);
                }
                errors++;
              }
              for (const key18 in data225) {
                if (
                  !(
                    key18 === "every_turns" ||
                    key18 === "every_minutes" ||
                    key18 === "same_failure_repeats" ||
                    key18 === "spend_fraction"
                  )
                ) {
                  const err383 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/58/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key18 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err383];
                  } else {
                    vErrors.push(err383);
                  }
                  errors++;
                }
              }
              if (data225.every_turns !== undefined) {
                let data226 = data225.every_turns;
                if (!(typeof data226 == "number" && !(data226 % 1) && !isNaN(data226) && isFinite(data226))) {
                  const err384 = {
                    instancePath: instancePath + "/value/every_turns",
                    schemaPath: "#/oneOf/58/properties/value/properties/every_turns/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err384];
                  } else {
                    vErrors.push(err384);
                  }
                  errors++;
                }
                if (typeof data226 == "number" && isFinite(data226)) {
                  if (data226 > 9007199254740991 || isNaN(data226)) {
                    const err385 = {
                      instancePath: instancePath + "/value/every_turns",
                      schemaPath: "#/oneOf/58/properties/value/properties/every_turns/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err385];
                    } else {
                      vErrors.push(err385);
                    }
                    errors++;
                  }
                  if (data226 < 1 || isNaN(data226)) {
                    const err386 = {
                      instancePath: instancePath + "/value/every_turns",
                      schemaPath: "#/oneOf/58/properties/value/properties/every_turns/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err386];
                    } else {
                      vErrors.push(err386);
                    }
                    errors++;
                  }
                }
              }
              if (data225.every_minutes !== undefined) {
                let data227 = data225.every_minutes;
                if (!(typeof data227 == "number" && !(data227 % 1) && !isNaN(data227) && isFinite(data227))) {
                  const err387 = {
                    instancePath: instancePath + "/value/every_minutes",
                    schemaPath: "#/oneOf/58/properties/value/properties/every_minutes/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err387];
                  } else {
                    vErrors.push(err387);
                  }
                  errors++;
                }
                if (typeof data227 == "number" && isFinite(data227)) {
                  if (data227 > 9007199254740991 || isNaN(data227)) {
                    const err388 = {
                      instancePath: instancePath + "/value/every_minutes",
                      schemaPath: "#/oneOf/58/properties/value/properties/every_minutes/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err388];
                    } else {
                      vErrors.push(err388);
                    }
                    errors++;
                  }
                  if (data227 < 1 || isNaN(data227)) {
                    const err389 = {
                      instancePath: instancePath + "/value/every_minutes",
                      schemaPath: "#/oneOf/58/properties/value/properties/every_minutes/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err389];
                    } else {
                      vErrors.push(err389);
                    }
                    errors++;
                  }
                }
              }
              if (data225.same_failure_repeats !== undefined) {
                let data228 = data225.same_failure_repeats;
                if (!(typeof data228 == "number" && !(data228 % 1) && !isNaN(data228) && isFinite(data228))) {
                  const err390 = {
                    instancePath: instancePath + "/value/same_failure_repeats",
                    schemaPath: "#/oneOf/58/properties/value/properties/same_failure_repeats/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err390];
                  } else {
                    vErrors.push(err390);
                  }
                  errors++;
                }
                if (typeof data228 == "number" && isFinite(data228)) {
                  if (data228 > 9007199254740991 || isNaN(data228)) {
                    const err391 = {
                      instancePath: instancePath + "/value/same_failure_repeats",
                      schemaPath: "#/oneOf/58/properties/value/properties/same_failure_repeats/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err391];
                    } else {
                      vErrors.push(err391);
                    }
                    errors++;
                  }
                  if (data228 < 1 || isNaN(data228)) {
                    const err392 = {
                      instancePath: instancePath + "/value/same_failure_repeats",
                      schemaPath: "#/oneOf/58/properties/value/properties/same_failure_repeats/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err392];
                    } else {
                      vErrors.push(err392);
                    }
                    errors++;
                  }
                }
              }
              if (data225.spend_fraction !== undefined) {
                let data229 = data225.spend_fraction;
                if (typeof data229 == "number" && isFinite(data229)) {
                  if (data229 < 0 || isNaN(data229)) {
                    const err393 = {
                      instancePath: instancePath + "/value/spend_fraction",
                      schemaPath: "#/oneOf/58/properties/value/properties/spend_fraction/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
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
                    instancePath: instancePath + "/value/spend_fraction",
                    schemaPath: "#/oneOf/58/properties/value/properties/spend_fraction/type",
                    keyword: "type",
                    params: { type: "number" },
                    message: "must be number",
                  };
                  if (vErrors === null) {
                    vErrors = [err394];
                  } else {
                    vErrors.push(err394);
                  }
                  errors++;
                }
              }
            } else {
              const err395 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/58/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err395];
              } else {
                vErrors.push(err395);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "human_step.remind_schedule") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("human_step.remind_schedule" !== data.key) {
              const err396 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/59/properties/key/const",
                keyword: "const",
                params: { allowedValue: "human_step.remind_schedule" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err396];
              } else {
                vErrors.push(err396);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err397 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/59/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err397];
            } else {
              vErrors.push(err397);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (
              !validate24(data.value, {
                instancePath: instancePath + "/value",
                parentData: data,
                parentDataProperty: "value",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
              errors = vErrors.length;
            }
          }
        }
      } else if (tag0 === "machine.providers.claude.cli_version") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.claude.cli_version" !== data.key) {
              const err398 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/60/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.claude.cli_version" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err398];
              } else {
                vErrors.push(err398);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err399 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/60/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err399];
            } else {
              vErrors.push(err399);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data235 = data.value;
            if (typeof data235 === "string") {
              if (!pattern34.test(data235)) {
                const err400 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/60/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
                  message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err400];
                } else {
                  vErrors.push(err400);
                }
                errors++;
              }
            } else {
              const err401 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/60/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err401];
              } else {
                vErrors.push(err401);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.codex.cli_version") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.codex.cli_version" !== data.key) {
              const err402 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/61/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.codex.cli_version" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err402];
              } else {
                vErrors.push(err402);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err403 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/61/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err403];
            } else {
              vErrors.push(err403);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data238 = data.value;
            if (typeof data238 === "string") {
              if (!pattern34.test(data238)) {
                const err404 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/61/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
                  message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err404];
                } else {
                  vErrors.push(err404);
                }
                errors++;
              }
            } else {
              const err405 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/61/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err405];
              } else {
                vErrors.push(err405);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.agy.cli_version") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.agy.cli_version" !== data.key) {
              const err406 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/62/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.agy.cli_version" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err406];
              } else {
                vErrors.push(err406);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err407 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/62/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err407];
            } else {
              vErrors.push(err407);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data241 = data.value;
            if (typeof data241 === "string") {
              if (!pattern34.test(data241)) {
                const err408 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/62/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
                  message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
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
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/62/properties/value/type",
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
        }
      } else if (tag0 === "machine.providers.claude.self_test") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.claude.self_test" !== data.key) {
              const err410 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/63/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.claude.self_test" },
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
          if (data.member !== undefined) {
            const err411 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/63/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err411];
            } else {
              vErrors.push(err411);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data244 = data.value;
            if (typeof data244 !== "string") {
              const err412 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/63/properties/value/type",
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
            if (!(data244 === "on_start" || data244 === "on_version_change")) {
              const err413 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/63/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[63].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err413];
              } else {
                vErrors.push(err413);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.codex.self_test") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.codex.self_test" !== data.key) {
              const err414 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/64/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.codex.self_test" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err414];
              } else {
                vErrors.push(err414);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err415 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/64/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err415];
            } else {
              vErrors.push(err415);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data247 = data.value;
            if (typeof data247 !== "string") {
              const err416 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/64/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err416];
              } else {
                vErrors.push(err416);
              }
              errors++;
            }
            if (!(data247 === "on_start" || data247 === "on_version_change")) {
              const err417 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/64/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[64].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err417];
              } else {
                vErrors.push(err417);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.agy.self_test") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.agy.self_test" !== data.key) {
              const err418 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/65/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.agy.self_test" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err418];
              } else {
                vErrors.push(err418);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err419 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/65/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err419];
            } else {
              vErrors.push(err419);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data250 = data.value;
            if (typeof data250 !== "string") {
              const err420 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/65/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err420];
              } else {
                vErrors.push(err420);
              }
              errors++;
            }
            if (!(data250 === "on_start" || data250 === "on_version_change")) {
              const err421 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/65/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[65].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err421];
              } else {
                vErrors.push(err421);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.claude") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.claude" !== data.key) {
              const err422 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/66/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.claude" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err422];
              } else {
                vErrors.push(err422);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err423 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/66/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err423];
            } else {
              vErrors.push(err423);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data253 = data.value;
            if (data253 && typeof data253 == "object" && !Array.isArray(data253)) {
              if (data253.adapter === undefined) {
                const err424 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/66/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "adapter" },
                  message: "must have required property '" + "adapter" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err424];
                } else {
                  vErrors.push(err424);
                }
                errors++;
              }
              if (data253.image === undefined) {
                const err425 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/66/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "image" },
                  message: "must have required property '" + "image" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err425];
                } else {
                  vErrors.push(err425);
                }
                errors++;
              }
              for (const key19 in data253) {
                if (!(key19 === "adapter" || key19 === "image")) {
                  const err426 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/66/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key19 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err426];
                  } else {
                    vErrors.push(err426);
                  }
                  errors++;
                }
              }
              if (data253.adapter !== undefined) {
                let data254 = data253.adapter;
                if (typeof data254 === "string") {
                  if (!pattern18.test(data254)) {
                    const err427 = {
                      instancePath: instancePath + "/value/adapter",
                      schemaPath: "#/oneOf/66/properties/value/properties/adapter/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err427];
                    } else {
                      vErrors.push(err427);
                    }
                    errors++;
                  }
                } else {
                  const err428 = {
                    instancePath: instancePath + "/value/adapter",
                    schemaPath: "#/oneOf/66/properties/value/properties/adapter/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err428];
                  } else {
                    vErrors.push(err428);
                  }
                  errors++;
                }
              }
              if (data253.image !== undefined) {
                let data255 = data253.image;
                if (typeof data255 === "string") {
                  if (func3(data255) < 1) {
                    const err429 = {
                      instancePath: instancePath + "/value/image",
                      schemaPath: "#/oneOf/66/properties/value/properties/image/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err429];
                    } else {
                      vErrors.push(err429);
                    }
                    errors++;
                  }
                } else {
                  const err430 = {
                    instancePath: instancePath + "/value/image",
                    schemaPath: "#/oneOf/66/properties/value/properties/image/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err430];
                  } else {
                    vErrors.push(err430);
                  }
                  errors++;
                }
              }
            } else {
              const err431 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/66/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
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
      } else if (tag0 === "machine.providers.codex") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.codex" !== data.key) {
              const err432 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/67/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.codex" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err432];
              } else {
                vErrors.push(err432);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err433 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/67/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err433];
            } else {
              vErrors.push(err433);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data258 = data.value;
            if (data258 && typeof data258 == "object" && !Array.isArray(data258)) {
              if (data258.adapter === undefined) {
                const err434 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/67/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "adapter" },
                  message: "must have required property '" + "adapter" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err434];
                } else {
                  vErrors.push(err434);
                }
                errors++;
              }
              if (data258.image === undefined) {
                const err435 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/67/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "image" },
                  message: "must have required property '" + "image" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err435];
                } else {
                  vErrors.push(err435);
                }
                errors++;
              }
              for (const key20 in data258) {
                if (!(key20 === "adapter" || key20 === "image")) {
                  const err436 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/67/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key20 },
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
              if (data258.adapter !== undefined) {
                let data259 = data258.adapter;
                if (typeof data259 === "string") {
                  if (!pattern18.test(data259)) {
                    const err437 = {
                      instancePath: instancePath + "/value/adapter",
                      schemaPath: "#/oneOf/67/properties/value/properties/adapter/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                    instancePath: instancePath + "/value/adapter",
                    schemaPath: "#/oneOf/67/properties/value/properties/adapter/type",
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
              if (data258.image !== undefined) {
                let data260 = data258.image;
                if (typeof data260 === "string") {
                  if (func3(data260) < 1) {
                    const err439 = {
                      instancePath: instancePath + "/value/image",
                      schemaPath: "#/oneOf/67/properties/value/properties/image/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err439];
                    } else {
                      vErrors.push(err439);
                    }
                    errors++;
                  }
                } else {
                  const err440 = {
                    instancePath: instancePath + "/value/image",
                    schemaPath: "#/oneOf/67/properties/value/properties/image/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err440];
                  } else {
                    vErrors.push(err440);
                  }
                  errors++;
                }
              }
            } else {
              const err441 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/67/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err441];
              } else {
                vErrors.push(err441);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.providers.agy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.providers.agy" !== data.key) {
              const err442 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/68/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.providers.agy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err442];
              } else {
                vErrors.push(err442);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err443 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/68/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err443];
            } else {
              vErrors.push(err443);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data263 = data.value;
            if (data263 && typeof data263 == "object" && !Array.isArray(data263)) {
              if (data263.adapter === undefined) {
                const err444 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/68/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "adapter" },
                  message: "must have required property '" + "adapter" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err444];
                } else {
                  vErrors.push(err444);
                }
                errors++;
              }
              if (data263.image === undefined) {
                const err445 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/68/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "image" },
                  message: "must have required property '" + "image" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err445];
                } else {
                  vErrors.push(err445);
                }
                errors++;
              }
              for (const key21 in data263) {
                if (!(key21 === "adapter" || key21 === "image")) {
                  const err446 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/68/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key21 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err446];
                  } else {
                    vErrors.push(err446);
                  }
                  errors++;
                }
              }
              if (data263.adapter !== undefined) {
                let data264 = data263.adapter;
                if (typeof data264 === "string") {
                  if (!pattern18.test(data264)) {
                    const err447 = {
                      instancePath: instancePath + "/value/adapter",
                      schemaPath: "#/oneOf/68/properties/value/properties/adapter/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                    instancePath: instancePath + "/value/adapter",
                    schemaPath: "#/oneOf/68/properties/value/properties/adapter/type",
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
              if (data263.image !== undefined) {
                let data265 = data263.image;
                if (typeof data265 === "string") {
                  if (func3(data265) < 1) {
                    const err449 = {
                      instancePath: instancePath + "/value/image",
                      schemaPath: "#/oneOf/68/properties/value/properties/image/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err449];
                    } else {
                      vErrors.push(err449);
                    }
                    errors++;
                  }
                } else {
                  const err450 = {
                    instancePath: instancePath + "/value/image",
                    schemaPath: "#/oneOf/68/properties/value/properties/image/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err450];
                  } else {
                    vErrors.push(err450);
                  }
                  errors++;
                }
              }
            } else {
              const err451 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/68/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err451];
              } else {
                vErrors.push(err451);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "machine.capabilities") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("machine.capabilities" !== data.key) {
              const err452 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/69/properties/key/const",
                keyword: "const",
                params: { allowedValue: "machine.capabilities" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err452];
              } else {
                vErrors.push(err452);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err453 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/69/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err453];
            } else {
              vErrors.push(err453);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data268 = data.value;
            if (Array.isArray(data268)) {
              const len9 = data268.length;
              for (let i15 = 0; i15 < len9; i15++) {
                let data269 = data268[i15];
                if (typeof data269 === "string") {
                  if (!pattern18.test(data269)) {
                    const err454 = {
                      instancePath: instancePath + "/value/" + i15,
                      schemaPath: "#/oneOf/69/properties/value/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err454];
                    } else {
                      vErrors.push(err454);
                    }
                    errors++;
                  }
                } else {
                  const err455 = {
                    instancePath: instancePath + "/value/" + i15,
                    schemaPath: "#/oneOf/69/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err455];
                  } else {
                    vErrors.push(err455);
                  }
                  errors++;
                }
              }
              let i16 = data268.length;
              let j6;
              if (i16 > 1) {
                const indices4 = {};
                for (; i16--; ) {
                  let item4 = data268[i16];
                  if (typeof item4 !== "string") {
                    continue;
                  }
                  if (typeof indices4[item4] == "number") {
                    j6 = indices4[item4];
                    const err456 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/69/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i16, j: j6 },
                      message: "must NOT have duplicate items (items ## " + j6 + " and " + i16 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err456];
                    } else {
                      vErrors.push(err456);
                    }
                    errors++;
                    break;
                  }
                  indices4[item4] = i16;
                }
              }
            } else {
              const err457 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/69/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err457];
              } else {
                vErrors.push(err457);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "user.model_profiles.{id}") {
        const _errs444 = errors;
        let valid213 = false;
        let passing4 = null;
        const _errs445 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err458 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/70/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err458];
            } else {
              vErrors.push(err458);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data271 = data.value;
            if (data271 && typeof data271 == "object" && !Array.isArray(data271)) {
              for (const key22 in data271) {
                if (!pattern7.test(key22)) {
                  const err459 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/70/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key22 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err459];
                  } else {
                    vErrors.push(err459);
                  }
                  errors++;
                }
              }
              for (const key23 in data271) {
                if (pattern7.test(key23)) {
                  let data272 = data271[key23];
                  if (data272 && typeof data272 == "object" && !Array.isArray(data272)) {
                    if (data272.provider === undefined) {
                      const err460 = {
                        instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                        keyword: "required",
                        params: { missingProperty: "provider" },
                        message: "must have required property '" + "provider" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err460];
                      } else {
                        vErrors.push(err460);
                      }
                      errors++;
                    }
                    if (data272.model === undefined) {
                      const err461 = {
                        instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                        keyword: "required",
                        params: { missingProperty: "model" },
                        message: "must have required property '" + "model" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err461];
                      } else {
                        vErrors.push(err461);
                      }
                      errors++;
                    }
                    if (data272.effort === undefined) {
                      const err462 = {
                        instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                        keyword: "required",
                        params: { missingProperty: "effort" },
                        message: "must have required property '" + "effort" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err462];
                      } else {
                        vErrors.push(err462);
                      }
                      errors++;
                    }
                    if (data272.modelClass === undefined) {
                      const err463 = {
                        instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                        keyword: "required",
                        params: { missingProperty: "modelClass" },
                        message: "must have required property '" + "modelClass" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err463];
                      } else {
                        vErrors.push(err463);
                      }
                      errors++;
                    }
                    for (const key24 in data272) {
                      if (
                        !(key24 === "provider" || key24 === "model" || key24 === "effort" || key24 === "modelClass")
                      ) {
                        const err464 = {
                          instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key24 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err464];
                        } else {
                          vErrors.push(err464);
                        }
                        errors++;
                      }
                    }
                    if (data272.provider !== undefined) {
                      let data273 = data272.provider;
                      if (typeof data273 !== "string") {
                        const err465 = {
                          instancePath:
                            instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/provider",
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err465];
                        } else {
                          vErrors.push(err465);
                        }
                        errors++;
                      }
                      if (!(data273 === "claude" || data273 === "codex" || data273 === "agy")) {
                        const err466 = {
                          instancePath:
                            instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/provider",
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/enum",
                          keyword: "enum",
                          params: {
                            allowedValues:
                              schema31.oneOf[70].oneOf[0].properties.value.patternProperties[
                                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                              ].properties.provider.enum,
                          },
                          message: "must be equal to one of the allowed values",
                        };
                        if (vErrors === null) {
                          vErrors = [err466];
                        } else {
                          vErrors.push(err466);
                        }
                        errors++;
                      }
                    }
                    if (data272.model !== undefined) {
                      let data274 = data272.model;
                      if (typeof data274 === "string") {
                        if (func3(data274) < 1) {
                          const err467 = {
                            instancePath:
                              instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/model",
                            schemaPath:
                              "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err467];
                          } else {
                            vErrors.push(err467);
                          }
                          errors++;
                        }
                      } else {
                        const err468 = {
                          instancePath:
                            instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/model",
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err468];
                        } else {
                          vErrors.push(err468);
                        }
                        errors++;
                      }
                    }
                    if (data272.effort !== undefined) {
                      let data275 = data272.effort;
                      if (typeof data275 === "string") {
                        if (!pattern18.test(data275)) {
                          const err469 = {
                            instancePath:
                              instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/effort",
                            schemaPath:
                              "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err469];
                          } else {
                            vErrors.push(err469);
                          }
                          errors++;
                        }
                      } else {
                        const err470 = {
                          instancePath:
                            instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/effort",
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err470];
                        } else {
                          vErrors.push(err470);
                        }
                        errors++;
                      }
                    }
                    if (data272.modelClass !== undefined) {
                      let data276 = data272.modelClass;
                      if (typeof data276 === "string") {
                        if (!pattern18.test(data276)) {
                          const err471 = {
                            instancePath:
                              instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/modelClass",
                            schemaPath:
                              "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err471];
                          } else {
                            vErrors.push(err471);
                          }
                          errors++;
                        }
                      } else {
                        const err472 = {
                          instancePath:
                            instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1") + "/modelClass",
                          schemaPath:
                            "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err472];
                        } else {
                          vErrors.push(err472);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err473 = {
                      instancePath: instancePath + "/value/" + key23.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/70/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err473];
                    } else {
                      vErrors.push(err473);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err474 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/70/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err474];
              } else {
                vErrors.push(err474);
              }
              errors++;
            }
          }
        }
        var _valid4 = _errs445 === errors;
        if (_valid4) {
          valid213 = true;
          passing4 = 0;
          var props5 = {};
          props5.member = true;
          props5.value = true;
        }
        const _errs460 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err475 = {
              instancePath,
              schemaPath: "#/oneOf/70/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err475];
            } else {
              vErrors.push(err475);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data277 = data.member;
            if (typeof data277 === "string") {
              if (!pattern7.test(data277)) {
                const err476 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/70/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err476];
                } else {
                  vErrors.push(err476);
                }
                errors++;
              }
            } else {
              const err477 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/70/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err477];
              } else {
                vErrors.push(err477);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data278 = data.value;
            if (data278 && typeof data278 == "object" && !Array.isArray(data278)) {
              if (data278.provider === undefined) {
                const err478 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/70/oneOf/1/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "provider" },
                  message: "must have required property '" + "provider" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err478];
                } else {
                  vErrors.push(err478);
                }
                errors++;
              }
              if (data278.model === undefined) {
                const err479 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/70/oneOf/1/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "model" },
                  message: "must have required property '" + "model" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err479];
                } else {
                  vErrors.push(err479);
                }
                errors++;
              }
              if (data278.effort === undefined) {
                const err480 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/70/oneOf/1/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "effort" },
                  message: "must have required property '" + "effort" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err480];
                } else {
                  vErrors.push(err480);
                }
                errors++;
              }
              if (data278.modelClass === undefined) {
                const err481 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/70/oneOf/1/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "modelClass" },
                  message: "must have required property '" + "modelClass" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err481];
                } else {
                  vErrors.push(err481);
                }
                errors++;
              }
              for (const key25 in data278) {
                if (!(key25 === "provider" || key25 === "model" || key25 === "effort" || key25 === "modelClass")) {
                  const err482 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key25 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err482];
                  } else {
                    vErrors.push(err482);
                  }
                  errors++;
                }
              }
              if (data278.provider !== undefined) {
                let data279 = data278.provider;
                if (typeof data279 !== "string") {
                  const err483 = {
                    instancePath: instancePath + "/value/provider",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/provider/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err483];
                  } else {
                    vErrors.push(err483);
                  }
                  errors++;
                }
                if (!(data279 === "claude" || data279 === "codex" || data279 === "agy")) {
                  const err484 = {
                    instancePath: instancePath + "/value/provider",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/provider/enum",
                    keyword: "enum",
                    params: { allowedValues: schema31.oneOf[70].oneOf[1].properties.value.properties.provider.enum },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err484];
                  } else {
                    vErrors.push(err484);
                  }
                  errors++;
                }
              }
              if (data278.model !== undefined) {
                let data280 = data278.model;
                if (typeof data280 === "string") {
                  if (func3(data280) < 1) {
                    const err485 = {
                      instancePath: instancePath + "/value/model",
                      schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/model/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err485];
                    } else {
                      vErrors.push(err485);
                    }
                    errors++;
                  }
                } else {
                  const err486 = {
                    instancePath: instancePath + "/value/model",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/model/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err486];
                  } else {
                    vErrors.push(err486);
                  }
                  errors++;
                }
              }
              if (data278.effort !== undefined) {
                let data281 = data278.effort;
                if (typeof data281 === "string") {
                  if (!pattern18.test(data281)) {
                    const err487 = {
                      instancePath: instancePath + "/value/effort",
                      schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/effort/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err487];
                    } else {
                      vErrors.push(err487);
                    }
                    errors++;
                  }
                } else {
                  const err488 = {
                    instancePath: instancePath + "/value/effort",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/effort/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err488];
                  } else {
                    vErrors.push(err488);
                  }
                  errors++;
                }
              }
              if (data278.modelClass !== undefined) {
                let data282 = data278.modelClass;
                if (typeof data282 === "string") {
                  if (!pattern18.test(data282)) {
                    const err489 = {
                      instancePath: instancePath + "/value/modelClass",
                      schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/modelClass/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err489];
                    } else {
                      vErrors.push(err489);
                    }
                    errors++;
                  }
                } else {
                  const err490 = {
                    instancePath: instancePath + "/value/modelClass",
                    schemaPath: "#/oneOf/70/oneOf/1/properties/value/properties/modelClass/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err490];
                  } else {
                    vErrors.push(err490);
                  }
                  errors++;
                }
              }
            } else {
              const err491 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/70/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err491];
              } else {
                vErrors.push(err491);
              }
              errors++;
            }
          }
        }
        var _valid4 = _errs460 === errors;
        if (_valid4 && valid213) {
          valid213 = false;
          passing4 = [passing4, 1];
        } else {
          if (_valid4) {
            valid213 = true;
            passing4 = 1;
            if (props5 !== true) {
              props5 = props5 || {};
              props5.member = true;
              props5.value = true;
            }
          }
        }
        if (!valid213) {
          const err492 = {
            instancePath,
            schemaPath: "#/oneOf/70/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing4 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err492];
          } else {
            vErrors.push(err492);
          }
          errors++;
        } else {
          errors = _errs444;
          if (vErrors !== null) {
            if (_errs444) {
              vErrors.length = _errs444;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props5 !== true) {
            props5 = props5 || {};
            props5.key = true;
          }
          if (data.key !== undefined) {
            if ("user.model_profiles.{id}" !== data.key) {
              const err493 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/70/properties/key/const",
                keyword: "const",
                params: { allowedValue: "user.model_profiles.{id}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err493];
              } else {
                vErrors.push(err493);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.bindings.{role}") {
        const _errs476 = errors;
        let valid221 = false;
        let passing5 = null;
        const _errs477 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err494 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/71/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err494];
            } else {
              vErrors.push(err494);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data285 = data.value;
            if (data285 && typeof data285 == "object" && !Array.isArray(data285)) {
              for (const key26 in data285) {
                if (!pattern7.test(key26)) {
                  const err495 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/71/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key26 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err495];
                  } else {
                    vErrors.push(err495);
                  }
                  errors++;
                }
              }
              for (const key27 in data285) {
                if (pattern7.test(key27)) {
                  let data286 = data285[key27];
                  if (data286 && typeof data286 == "object" && !Array.isArray(data286)) {
                    if (data286.chain === undefined) {
                      const err496 = {
                        instancePath: instancePath + "/value/" + key27.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                        keyword: "required",
                        params: { missingProperty: "chain" },
                        message: "must have required property '" + "chain" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err496];
                      } else {
                        vErrors.push(err496);
                      }
                      errors++;
                    }
                    for (const key28 in data286) {
                      if (!(key28 === "chain" || key28 === "distinct_provider_from")) {
                        const err497 = {
                          instancePath: instancePath + "/value/" + key27.replace(/~/g, "~0").replace(/\//g, "~1"),
                          schemaPath:
                            "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key28 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err497];
                        } else {
                          vErrors.push(err497);
                        }
                        errors++;
                      }
                    }
                    if (data286.chain !== undefined) {
                      let data287 = data286.chain;
                      if (Array.isArray(data287)) {
                        const len10 = data287.length;
                        for (let i17 = 0; i17 < len10; i17++) {
                          let data288 = data287[i17];
                          if (typeof data288 === "string") {
                            if (!pattern18.test(data288)) {
                              const err498 = {
                                instancePath:
                                  instancePath +
                                  "/value/" +
                                  key27.replace(/~/g, "~0").replace(/\//g, "~1") +
                                  "/chain/" +
                                  i17,
                                schemaPath:
                                  "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/pattern",
                                keyword: "pattern",
                                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                              };
                              if (vErrors === null) {
                                vErrors = [err498];
                              } else {
                                vErrors.push(err498);
                              }
                              errors++;
                            }
                          } else {
                            const err499 = {
                              instancePath:
                                instancePath +
                                "/value/" +
                                key27.replace(/~/g, "~0").replace(/\//g, "~1") +
                                "/chain/" +
                                i17,
                              schemaPath:
                                "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err499];
                            } else {
                              vErrors.push(err499);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err500 = {
                          instancePath:
                            instancePath + "/value/" + key27.replace(/~/g, "~0").replace(/\//g, "~1") + "/chain",
                          schemaPath:
                            "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/type",
                          keyword: "type",
                          params: { type: "array" },
                          message: "must be array",
                        };
                        if (vErrors === null) {
                          vErrors = [err500];
                        } else {
                          vErrors.push(err500);
                        }
                        errors++;
                      }
                    }
                    if (data286.distinct_provider_from !== undefined) {
                      let data289 = data286.distinct_provider_from;
                      if (typeof data289 === "string") {
                        if (!pattern18.test(data289)) {
                          const err501 = {
                            instancePath:
                              instancePath +
                              "/value/" +
                              key27.replace(/~/g, "~0").replace(/\//g, "~1") +
                              "/distinct_provider_from",
                            schemaPath:
                              "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err501];
                          } else {
                            vErrors.push(err501);
                          }
                          errors++;
                        }
                      } else {
                        const err502 = {
                          instancePath:
                            instancePath +
                            "/value/" +
                            key27.replace(/~/g, "~0").replace(/\//g, "~1") +
                            "/distinct_provider_from",
                          schemaPath:
                            "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err502];
                        } else {
                          vErrors.push(err502);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err503 = {
                      instancePath: instancePath + "/value/" + key27.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/71/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err503];
                    } else {
                      vErrors.push(err503);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err504 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/71/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err504];
              } else {
                vErrors.push(err504);
              }
              errors++;
            }
          }
        }
        var _valid5 = _errs477 === errors;
        if (_valid5) {
          valid221 = true;
          passing5 = 0;
          var props6 = {};
          props6.member = true;
          props6.value = true;
        }
        const _errs490 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err505 = {
              instancePath,
              schemaPath: "#/oneOf/71/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err505];
            } else {
              vErrors.push(err505);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data290 = data.member;
            if (typeof data290 === "string") {
              if (!pattern7.test(data290)) {
                const err506 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/71/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err506];
                } else {
                  vErrors.push(err506);
                }
                errors++;
              }
            } else {
              const err507 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/71/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err507];
              } else {
                vErrors.push(err507);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data291 = data.value;
            if (data291 && typeof data291 == "object" && !Array.isArray(data291)) {
              if (data291.chain === undefined) {
                const err508 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/71/oneOf/1/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "chain" },
                  message: "must have required property '" + "chain" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err508];
                } else {
                  vErrors.push(err508);
                }
                errors++;
              }
              for (const key29 in data291) {
                if (!(key29 === "chain" || key29 === "distinct_provider_from")) {
                  const err509 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/71/oneOf/1/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key29 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err509];
                  } else {
                    vErrors.push(err509);
                  }
                  errors++;
                }
              }
              if (data291.chain !== undefined) {
                let data292 = data291.chain;
                if (Array.isArray(data292)) {
                  const len11 = data292.length;
                  for (let i18 = 0; i18 < len11; i18++) {
                    let data293 = data292[i18];
                    if (typeof data293 === "string") {
                      if (!pattern18.test(data293)) {
                        const err510 = {
                          instancePath: instancePath + "/value/chain/" + i18,
                          schemaPath: "#/oneOf/71/oneOf/1/properties/value/properties/chain/items/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err510];
                        } else {
                          vErrors.push(err510);
                        }
                        errors++;
                      }
                    } else {
                      const err511 = {
                        instancePath: instancePath + "/value/chain/" + i18,
                        schemaPath: "#/oneOf/71/oneOf/1/properties/value/properties/chain/items/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err511];
                      } else {
                        vErrors.push(err511);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err512 = {
                    instancePath: instancePath + "/value/chain",
                    schemaPath: "#/oneOf/71/oneOf/1/properties/value/properties/chain/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err512];
                  } else {
                    vErrors.push(err512);
                  }
                  errors++;
                }
              }
              if (data291.distinct_provider_from !== undefined) {
                let data294 = data291.distinct_provider_from;
                if (typeof data294 === "string") {
                  if (!pattern18.test(data294)) {
                    const err513 = {
                      instancePath: instancePath + "/value/distinct_provider_from",
                      schemaPath: "#/oneOf/71/oneOf/1/properties/value/properties/distinct_provider_from/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err513];
                    } else {
                      vErrors.push(err513);
                    }
                    errors++;
                  }
                } else {
                  const err514 = {
                    instancePath: instancePath + "/value/distinct_provider_from",
                    schemaPath: "#/oneOf/71/oneOf/1/properties/value/properties/distinct_provider_from/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err514];
                  } else {
                    vErrors.push(err514);
                  }
                  errors++;
                }
              }
            } else {
              const err515 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/71/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err515];
              } else {
                vErrors.push(err515);
              }
              errors++;
            }
          }
        }
        var _valid5 = _errs490 === errors;
        if (_valid5 && valid221) {
          valid221 = false;
          passing5 = [passing5, 1];
        } else {
          if (_valid5) {
            valid221 = true;
            passing5 = 1;
            if (props6 !== true) {
              props6 = props6 || {};
              props6.member = true;
              props6.value = true;
            }
          }
        }
        if (!valid221) {
          const err516 = {
            instancePath,
            schemaPath: "#/oneOf/71/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing5 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err516];
          } else {
            vErrors.push(err516);
          }
          errors++;
        } else {
          errors = _errs476;
          if (vErrors !== null) {
            if (_errs476) {
              vErrors.length = _errs476;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props6 !== true) {
            props6 = props6 || {};
            props6.key = true;
          }
          if (data.key !== undefined) {
            if ("project.bindings.{role}" !== data.key) {
              const err517 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/71/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.bindings.{role}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err517];
              } else {
                vErrors.push(err517);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.bindings.removal_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.bindings.removal_mode" !== data.key) {
              const err518 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/72/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.bindings.removal_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err518];
              } else {
                vErrors.push(err518);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err519 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/72/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err519];
            } else {
              vErrors.push(err519);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data298 = data.value;
            if (typeof data298 !== "string") {
              const err520 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/72/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err520];
              } else {
                vErrors.push(err520);
              }
              errors++;
            }
            if (!(data298 === "drain" || data298 === "stop_now")) {
              const err521 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/72/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[72].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err521];
              } else {
                vErrors.push(err521);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "failover.wait_under") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("failover.wait_under" !== data.key) {
              const err522 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/73/properties/key/const",
                keyword: "const",
                params: { allowedValue: "failover.wait_under" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err522];
              } else {
                vErrors.push(err522);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err523 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/73/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err523];
            } else {
              vErrors.push(err523);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data301 = data.value;
            if (typeof data301 === "string") {
              if (!pattern19.test(data301)) {
                const err524 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err524];
                } else {
                  vErrors.push(err524);
                }
                errors++;
              }
            } else {
              const err525 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err525];
              } else {
                vErrors.push(err525);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "failover.on_exhausted") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("failover.on_exhausted" !== data.key) {
              const err526 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/74/properties/key/const",
                keyword: "const",
                params: { allowedValue: "failover.on_exhausted" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err526];
              } else {
                vErrors.push(err526);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err527 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/74/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err527];
            } else {
              vErrors.push(err527);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data304 = data.value;
            if (typeof data304 !== "string") {
              const err528 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/74/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err528];
              } else {
                vErrors.push(err528);
              }
              errors++;
            }
            if (!(data304 === "wait" || data304 === "ask")) {
              const err529 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/74/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[74].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err529];
              } else {
                vErrors.push(err529);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.placement") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.placement" !== data.key) {
              const err530 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/75/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.placement" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err530];
              } else {
                vErrors.push(err530);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err531 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/75/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err531];
            } else {
              vErrors.push(err531);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data307 = data.value;
            if (data307 && typeof data307 == "object" && !Array.isArray(data307)) {
              for (const key30 in data307) {
                if (!(key30 === "prefer" || key30 === "require")) {
                  const err532 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/75/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key30 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err532];
                  } else {
                    vErrors.push(err532);
                  }
                  errors++;
                }
              }
              if (data307.prefer !== undefined) {
                let data308 = data307.prefer;
                if (typeof data308 === "string") {
                  if (!pattern18.test(data308)) {
                    const err533 = {
                      instancePath: instancePath + "/value/prefer",
                      schemaPath: "#/oneOf/75/properties/value/properties/prefer/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err533];
                    } else {
                      vErrors.push(err533);
                    }
                    errors++;
                  }
                } else {
                  const err534 = {
                    instancePath: instancePath + "/value/prefer",
                    schemaPath: "#/oneOf/75/properties/value/properties/prefer/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err534];
                  } else {
                    vErrors.push(err534);
                  }
                  errors++;
                }
              }
              if (data307.require !== undefined) {
                let data309 = data307.require;
                if (Array.isArray(data309)) {
                  const len12 = data309.length;
                  for (let i19 = 0; i19 < len12; i19++) {
                    let data310 = data309[i19];
                    if (typeof data310 === "string") {
                      if (!pattern18.test(data310)) {
                        const err535 = {
                          instancePath: instancePath + "/value/require/" + i19,
                          schemaPath: "#/oneOf/75/properties/value/properties/require/items/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err535];
                        } else {
                          vErrors.push(err535);
                        }
                        errors++;
                      }
                    } else {
                      const err536 = {
                        instancePath: instancePath + "/value/require/" + i19,
                        schemaPath: "#/oneOf/75/properties/value/properties/require/items/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err536];
                      } else {
                        vErrors.push(err536);
                      }
                      errors++;
                    }
                  }
                  let i20 = data309.length;
                  let j7;
                  if (i20 > 1) {
                    const indices5 = {};
                    for (; i20--; ) {
                      let item5 = data309[i20];
                      if (typeof item5 !== "string") {
                        continue;
                      }
                      if (typeof indices5[item5] == "number") {
                        j7 = indices5[item5];
                        const err537 = {
                          instancePath: instancePath + "/value/require",
                          schemaPath: "#/oneOf/75/properties/value/properties/require/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i20, j: j7 },
                          message: "must NOT have duplicate items (items ## " + j7 + " and " + i20 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err537];
                        } else {
                          vErrors.push(err537);
                        }
                        errors++;
                        break;
                      }
                      indices5[item5] = i20;
                    }
                  }
                } else {
                  const err538 = {
                    instancePath: instancePath + "/value/require",
                    schemaPath: "#/oneOf/75/properties/value/properties/require/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err538];
                  } else {
                    vErrors.push(err538);
                  }
                  errors++;
                }
              }
            } else {
              const err539 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/75/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err539];
              } else {
                vErrors.push(err539);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.preset") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.preset" !== data.key) {
              const err540 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/76/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.preset" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err540];
              } else {
                vErrors.push(err540);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err541 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/76/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err541];
            } else {
              vErrors.push(err541);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data313 = data.value;
            if (typeof data313 !== "string") {
              const err542 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/76/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err542];
              } else {
                vErrors.push(err542);
              }
              errors++;
            }
            if (
              !(data313 === "observe" || data313 === "restricted" || data313 === "supervised" || data313 === "standard")
            ) {
              const err543 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/76/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[76].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err543];
              } else {
                vErrors.push(err543);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.hard_deny") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.hard_deny" !== data.key) {
              const err544 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/77/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.hard_deny" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err544];
              } else {
                vErrors.push(err544);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err545 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/77/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err545];
            } else {
              vErrors.push(err545);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data316 = data.value;
            if (Array.isArray(data316)) {
              const len13 = data316.length;
              for (let i21 = 0; i21 < len13; i21++) {
                let data317 = data316[i21];
                if (typeof data317 === "string") {
                  if (!pattern4.test(data317)) {
                    const err546 = {
                      instancePath: instancePath + "/value/" + i21,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err546];
                    } else {
                      vErrors.push(err546);
                    }
                    errors++;
                  }
                } else {
                  const err547 = {
                    instancePath: instancePath + "/value/" + i21,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err547];
                  } else {
                    vErrors.push(err547);
                  }
                  errors++;
                }
              }
              let i22 = data316.length;
              let j8;
              if (i22 > 1) {
                outer2: for (; i22--; ) {
                  for (j8 = i22; j8--; ) {
                    if (func0(data316[i22], data316[j8])) {
                      const err548 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/77/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i22, j: j8 },
                        message: "must NOT have duplicate items (items ## " + j8 + " and " + i22 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err548];
                      } else {
                        vErrors.push(err548);
                      }
                      errors++;
                      break outer2;
                    }
                  }
                }
              }
            } else {
              const err549 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/77/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err549];
              } else {
                vErrors.push(err549);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.protected_paths") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.protected_paths" !== data.key) {
              const err550 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/78/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.protected_paths" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err550];
              } else {
                vErrors.push(err550);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err551 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/78/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err551];
            } else {
              vErrors.push(err551);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data320 = data.value;
            if (Array.isArray(data320)) {
              const len14 = data320.length;
              for (let i23 = 0; i23 < len14; i23++) {
                let data321 = data320[i23];
                if (typeof data321 === "string") {
                  if (func3(data321) < 1) {
                    const err552 = {
                      instancePath: instancePath + "/value/" + i23,
                      schemaPath: "#/oneOf/78/properties/value/items/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err552];
                    } else {
                      vErrors.push(err552);
                    }
                    errors++;
                  }
                } else {
                  const err553 = {
                    instancePath: instancePath + "/value/" + i23,
                    schemaPath: "#/oneOf/78/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err553];
                  } else {
                    vErrors.push(err553);
                  }
                  errors++;
                }
              }
              let i24 = data320.length;
              let j9;
              if (i24 > 1) {
                const indices6 = {};
                for (; i24--; ) {
                  let item6 = data320[i24];
                  if (typeof item6 !== "string") {
                    continue;
                  }
                  if (typeof indices6[item6] == "number") {
                    j9 = indices6[item6];
                    const err554 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/78/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i24, j: j9 },
                      message: "must NOT have duplicate items (items ## " + j9 + " and " + i24 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err554];
                    } else {
                      vErrors.push(err554);
                    }
                    errors++;
                    break;
                  }
                  indices6[item6] = i24;
                }
              }
            } else {
              const err555 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/78/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err555];
              } else {
                vErrors.push(err555);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.approval.action_ttl") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.approval.action_ttl" !== data.key) {
              const err556 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/79/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.approval.action_ttl" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err556];
              } else {
                vErrors.push(err556);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err557 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/79/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err557];
            } else {
              vErrors.push(err557);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data324 = data.value;
            if (data324 && typeof data324 == "object" && !Array.isArray(data324)) {
              if (data324.t2 === undefined) {
                const err558 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/79/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "t2" },
                  message: "must have required property '" + "t2" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err558];
                } else {
                  vErrors.push(err558);
                }
                errors++;
              }
              if (data324.t3 === undefined) {
                const err559 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/79/properties/value/required",
                  keyword: "required",
                  params: { missingProperty: "t3" },
                  message: "must have required property '" + "t3" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err559];
                } else {
                  vErrors.push(err559);
                }
                errors++;
              }
              for (const key31 in data324) {
                if (!(key31 === "t2" || key31 === "t3")) {
                  const err560 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/79/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key31 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err560];
                  } else {
                    vErrors.push(err560);
                  }
                  errors++;
                }
              }
              if (data324.t2 !== undefined) {
                let data325 = data324.t2;
                if (typeof data325 === "string") {
                  if (!pattern19.test(data325)) {
                    const err561 = {
                      instancePath: instancePath + "/value/t2",
                      schemaPath: "urn:factory:common:Duration:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                      message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err561];
                    } else {
                      vErrors.push(err561);
                    }
                    errors++;
                  }
                } else {
                  const err562 = {
                    instancePath: instancePath + "/value/t2",
                    schemaPath: "urn:factory:common:Duration:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err562];
                  } else {
                    vErrors.push(err562);
                  }
                  errors++;
                }
              }
              if (data324.t3 !== undefined) {
                let data326 = data324.t3;
                if (typeof data326 === "string") {
                  if (!pattern19.test(data326)) {
                    const err563 = {
                      instancePath: instancePath + "/value/t3",
                      schemaPath: "urn:factory:common:Duration:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                      message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err563];
                    } else {
                      vErrors.push(err563);
                    }
                    errors++;
                  }
                } else {
                  const err564 = {
                    instancePath: instancePath + "/value/t3",
                    schemaPath: "urn:factory:common:Duration:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err564];
                  } else {
                    vErrors.push(err564);
                  }
                  errors++;
                }
              }
            } else {
              const err565 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/79/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err565];
              } else {
                vErrors.push(err565);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.cache_max_age") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.cache_max_age" !== data.key) {
              const err566 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/80/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.cache_max_age" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err566];
              } else {
                vErrors.push(err566);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err567 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/80/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err567];
            } else {
              vErrors.push(err567);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data329 = data.value;
            if (typeof data329 === "string") {
              if (!pattern19.test(data329)) {
                const err568 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err568];
                } else {
                  vErrors.push(err568);
                }
                errors++;
              }
            } else {
              const err569 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err569];
              } else {
                vErrors.push(err569);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.approval.t2_quorum_allowed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.approval.t2_quorum_allowed" !== data.key) {
              const err570 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/81/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.approval.t2_quorum_allowed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err570];
              } else {
                vErrors.push(err570);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err571 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/81/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err571];
            } else {
              vErrors.push(err571);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err572 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/81/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err572];
              } else {
                vErrors.push(err572);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "approvals.approver") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("approvals.approver" !== data.key) {
              const err573 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/82/properties/key/const",
                keyword: "const",
                params: { allowedValue: "approvals.approver" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err573];
              } else {
                vErrors.push(err573);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err574 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/82/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err574];
            } else {
              vErrors.push(err574);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data335 = data.value;
            if (typeof data335 !== "string") {
              const err575 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/82/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err575];
              } else {
                vErrors.push(err575);
              }
              errors++;
            }
            if (!(data335 === "owner" || data335 === "delegated_role")) {
              const err576 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/82/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[82].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err576];
              } else {
                vErrors.push(err576);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "approvals.structured_facts_model") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("approvals.structured_facts_model" !== data.key) {
              const err577 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/83/properties/key/const",
                keyword: "const",
                params: { allowedValue: "approvals.structured_facts_model" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err577];
              } else {
                vErrors.push(err577);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err578 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/83/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err578];
            } else {
              vErrors.push(err578);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data338 = data.value;
            if (typeof data338 !== "string") {
              const err579 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/83/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err579];
              } else {
                vErrors.push(err579);
              }
              errors++;
            }
            if (!(data338 === "off" || data338 === "local")) {
              const err580 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/83/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[83].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err580];
              } else {
                vErrors.push(err580);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.ship_gate.policy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.ship_gate.policy" !== data.key) {
              const err581 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/84/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.ship_gate.policy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err581];
              } else {
                vErrors.push(err581);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err582 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/84/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err582];
            } else {
              vErrors.push(err582);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data341 = data.value;
            if (typeof data341 !== "string") {
              const err583 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/84/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err583];
              } else {
                vErrors.push(err583);
              }
              errors++;
            }
            if (!(data341 === "always_ask" || data341 === "two_way_auto")) {
              const err584 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/84/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[84].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err584];
              } else {
                vErrors.push(err584);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.boundary") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.boundary" !== data.key) {
              const err585 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/85/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.boundary" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err585];
              } else {
                vErrors.push(err585);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err586 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/85/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err586];
            } else {
              vErrors.push(err586);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data344 = data.value;
            if (Array.isArray(data344)) {
              const len15 = data344.length;
              for (let i25 = 0; i25 < len15; i25++) {
                let data345 = data344[i25];
                if (typeof data345 === "string") {
                  if (!pattern4.test(data345)) {
                    const err587 = {
                      instancePath: instancePath + "/value/" + i25,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err587];
                    } else {
                      vErrors.push(err587);
                    }
                    errors++;
                  }
                } else {
                  const err588 = {
                    instancePath: instancePath + "/value/" + i25,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err588];
                  } else {
                    vErrors.push(err588);
                  }
                  errors++;
                }
              }
              let i26 = data344.length;
              let j10;
              if (i26 > 1) {
                outer3: for (; i26--; ) {
                  for (j10 = i26; j10--; ) {
                    if (func0(data344[i26], data344[j10])) {
                      const err589 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/85/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i26, j: j10 },
                        message: "must NOT have duplicate items (items ## " + j10 + " and " + i26 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err589];
                      } else {
                        vErrors.push(err589);
                      }
                      errors++;
                      break outer3;
                    }
                  }
                }
              }
            } else {
              const err590 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/85/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err590];
              } else {
                vErrors.push(err590);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.trust.sources") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.trust.sources" !== data.key) {
              const err591 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/86/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.trust.sources" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err591];
              } else {
                vErrors.push(err591);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err592 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/86/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err592];
            } else {
              vErrors.push(err592);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data348 = data.value;
            if (Array.isArray(data348)) {
              const len16 = data348.length;
              for (let i27 = 0; i27 < len16; i27++) {
                let data349 = data348[i27];
                if (typeof data349 === "string") {
                  if (!pattern4.test(data349)) {
                    const err593 = {
                      instancePath: instancePath + "/value/" + i27,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err593];
                    } else {
                      vErrors.push(err593);
                    }
                    errors++;
                  }
                } else {
                  const err594 = {
                    instancePath: instancePath + "/value/" + i27,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err594];
                  } else {
                    vErrors.push(err594);
                  }
                  errors++;
                }
              }
              let i28 = data348.length;
              let j11;
              if (i28 > 1) {
                outer4: for (; i28--; ) {
                  for (j11 = i28; j11--; ) {
                    if (func0(data348[i28], data348[j11])) {
                      const err595 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/86/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i28, j: j11 },
                        message: "must NOT have duplicate items (items ## " + j11 + " and " + i28 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err595];
                      } else {
                        vErrors.push(err595);
                      }
                      errors++;
                      break outer4;
                    }
                  }
                }
              }
            } else {
              const err596 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/86/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err596];
              } else {
                vErrors.push(err596);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "taint.pinned_dependencies") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("taint.pinned_dependencies" !== data.key) {
              const err597 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/87/properties/key/const",
                keyword: "const",
                params: { allowedValue: "taint.pinned_dependencies" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err597];
              } else {
                vErrors.push(err597);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err598 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/87/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err598];
            } else {
              vErrors.push(err598);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data352 = data.value;
            if (typeof data352 !== "string") {
              const err599 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/87/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err599];
              } else {
                vErrors.push(err599);
              }
              errors++;
            }
            if (!(data352 === "untrusted" || data352 === "trusted")) {
              const err600 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/87/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[87].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err600];
              } else {
                vErrors.push(err600);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "ci.tainted_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("ci.tainted_mode" !== data.key) {
              const err601 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/88/properties/key/const",
                keyword: "const",
                params: { allowedValue: "ci.tainted_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err601];
              } else {
                vErrors.push(err601);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err602 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/88/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err602];
            } else {
              vErrors.push(err602);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data355 = data.value;
            if (typeof data355 !== "string") {
              const err603 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/88/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err603];
              } else {
                vErrors.push(err603);
              }
              errors++;
            }
            if (!(data355 === "deny" || data355 === "after_approval" || data355 === "restricted_runner")) {
              const err604 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/88/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[88].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err604];
              } else {
                vErrors.push(err604);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.ci.runners") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.ci.runners" !== data.key) {
              const err605 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/89/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.ci.runners" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err605];
              } else {
                vErrors.push(err605);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err606 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/89/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err606];
            } else {
              vErrors.push(err606);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data358 = data.value;
            if (Array.isArray(data358)) {
              const len17 = data358.length;
              for (let i29 = 0; i29 < len17; i29++) {
                let data359 = data358[i29];
                if (typeof data359 === "string") {
                  if (!pattern4.test(data359)) {
                    const err607 = {
                      instancePath: instancePath + "/value/" + i29,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err607];
                    } else {
                      vErrors.push(err607);
                    }
                    errors++;
                  }
                } else {
                  const err608 = {
                    instancePath: instancePath + "/value/" + i29,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err608];
                  } else {
                    vErrors.push(err608);
                  }
                  errors++;
                }
              }
              let i30 = data358.length;
              let j12;
              if (i30 > 1) {
                outer5: for (; i30--; ) {
                  for (j12 = i30; j12--; ) {
                    if (func0(data358[i30], data358[j12])) {
                      const err609 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/89/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i30, j: j12 },
                        message: "must NOT have duplicate items (items ## " + j12 + " and " + i30 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err609];
                      } else {
                        vErrors.push(err609);
                      }
                      errors++;
                      break outer5;
                    }
                  }
                }
              }
            } else {
              const err610 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/89/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err610];
              } else {
                vErrors.push(err610);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "research.sensitive_web") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("research.sensitive_web" !== data.key) {
              const err611 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/90/properties/key/const",
                keyword: "const",
                params: { allowedValue: "research.sensitive_web" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err611];
              } else {
                vErrors.push(err611);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err612 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/90/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err612];
            } else {
              vErrors.push(err612);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data362 = data.value;
            if (typeof data362 !== "string") {
              const err613 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/90/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err613];
              } else {
                vErrors.push(err613);
              }
              errors++;
            }
            if (
              !(
                data362 === "deny" ||
                data362 === "release" ||
                data362 === "trusted_origins" ||
                data362 === "deterministic_release"
              )
            ) {
              const err614 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/90/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[90].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err614];
              } else {
                vErrors.push(err614);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "research.release.max_bytes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("research.release.max_bytes" !== data.key) {
              const err615 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/91/properties/key/const",
                keyword: "const",
                params: { allowedValue: "research.release.max_bytes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err615];
              } else {
                vErrors.push(err615);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err616 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/91/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err616];
            } else {
              vErrors.push(err616);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data365 = data.value;
            if (!(typeof data365 == "number" && !(data365 % 1) && !isNaN(data365) && isFinite(data365))) {
              const err617 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/91/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err617];
              } else {
                vErrors.push(err617);
              }
              errors++;
            }
            if (typeof data365 == "number" && isFinite(data365)) {
              if (data365 > 9007199254740991 || isNaN(data365)) {
                const err618 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/91/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err618];
                } else {
                  vErrors.push(err618);
                }
                errors++;
              }
              if (data365 < 1 || isNaN(data365)) {
                const err619 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/91/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err619];
                } else {
                  vErrors.push(err619);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "research.trusted_origins") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("research.trusted_origins" !== data.key) {
              const err620 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/92/properties/key/const",
                keyword: "const",
                params: { allowedValue: "research.trusted_origins" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err620];
              } else {
                vErrors.push(err620);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err621 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/92/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err621];
            } else {
              vErrors.push(err621);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data368 = data.value;
            if (Array.isArray(data368)) {
              const len18 = data368.length;
              for (let i31 = 0; i31 < len18; i31++) {
                let data369 = data368[i31];
                if (typeof data369 === "string") {
                  if (!pattern65.test(data369)) {
                    const err622 = {
                      instancePath: instancePath + "/value/" + i31,
                      schemaPath: "#/oneOf/92/properties/value/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                      message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err622];
                    } else {
                      vErrors.push(err622);
                    }
                    errors++;
                  }
                } else {
                  const err623 = {
                    instancePath: instancePath + "/value/" + i31,
                    schemaPath: "#/oneOf/92/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err623];
                  } else {
                    vErrors.push(err623);
                  }
                  errors++;
                }
              }
              let i32 = data368.length;
              let j13;
              if (i32 > 1) {
                const indices7 = {};
                for (; i32--; ) {
                  let item7 = data368[i32];
                  if (typeof item7 !== "string") {
                    continue;
                  }
                  if (typeof indices7[item7] == "number") {
                    j13 = indices7[item7];
                    const err624 = {
                      instancePath: instancePath + "/value",
                      schemaPath: "#/oneOf/92/properties/value/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i32, j: j13 },
                      message: "must NOT have duplicate items (items ## " + j13 + " and " + i32 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err624];
                    } else {
                      vErrors.push(err624);
                    }
                    errors++;
                    break;
                  }
                  indices7[item7] = i32;
                }
              }
            } else {
              const err625 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/92/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err625];
              } else {
                vErrors.push(err625);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.research.mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("policy.research.mode" !== data.key) {
              const err626 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/93/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.research.mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err626];
              } else {
                vErrors.push(err626);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err627 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/93/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err627];
            } else {
              vErrors.push(err627);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data372 = data.value;
            if (typeof data372 !== "string") {
              const err628 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/93/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err628];
              } else {
                vErrors.push(err628);
              }
              errors++;
            }
            if (!(data372 === "code_only" || data372 === "code_first" || data372 === "web_only")) {
              const err629 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/93/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[93].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err629];
              } else {
                vErrors.push(err629);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "secrets.on_detect") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("secrets.on_detect" !== data.key) {
              const err630 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/94/properties/key/const",
                keyword: "const",
                params: { allowedValue: "secrets.on_detect" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err630];
              } else {
                vErrors.push(err630);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err631 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/94/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err631];
            } else {
              vErrors.push(err631);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data375 = data.value;
            if (typeof data375 !== "string") {
              const err632 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/94/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err632];
              } else {
                vErrors.push(err632);
              }
              errors++;
            }
            if (!(data375 === "quarantine")) {
              const err633 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/94/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[94].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err633];
              } else {
                vErrors.push(err633);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.knowledge.shared_scopes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.knowledge.shared_scopes" !== data.key) {
              const err634 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/95/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.knowledge.shared_scopes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err634];
              } else {
                vErrors.push(err634);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err635 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/95/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err635];
            } else {
              vErrors.push(err635);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data378 = data.value;
            if (Array.isArray(data378)) {
              const len19 = data378.length;
              for (let i33 = 0; i33 < len19; i33++) {
                let data379 = data378[i33];
                if (typeof data379 === "string") {
                  if (!pattern4.test(data379)) {
                    const err636 = {
                      instancePath: instancePath + "/value/" + i33,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err636];
                    } else {
                      vErrors.push(err636);
                    }
                    errors++;
                  }
                } else {
                  const err637 = {
                    instancePath: instancePath + "/value/" + i33,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err637];
                  } else {
                    vErrors.push(err637);
                  }
                  errors++;
                }
              }
              let i34 = data378.length;
              let j14;
              if (i34 > 1) {
                outer6: for (; i34--; ) {
                  for (j14 = i34; j14--; ) {
                    if (func0(data378[i34], data378[j14])) {
                      const err638 = {
                        instancePath: instancePath + "/value",
                        schemaPath: "#/oneOf/95/properties/value/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i34, j: j14 },
                        message: "must NOT have duplicate items (items ## " + j14 + " and " + i34 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err638];
                      } else {
                        vErrors.push(err638);
                      }
                      errors++;
                      break outer6;
                    }
                  }
                }
              }
            } else {
              const err639 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/95/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err639];
              } else {
                vErrors.push(err639);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "temporal.namespace_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("temporal.namespace_mode" !== data.key) {
              const err640 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/96/properties/key/const",
                keyword: "const",
                params: { allowedValue: "temporal.namespace_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err640];
              } else {
                vErrors.push(err640);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err641 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/96/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err641];
            } else {
              vErrors.push(err641);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data382 = data.value;
            if (typeof data382 !== "string") {
              const err642 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/96/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err642];
              } else {
                vErrors.push(err642);
              }
              errors++;
            }
            if (!(data382 === "per_project" || data382 === "shared")) {
              const err643 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/96/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[96].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err643];
              } else {
                vErrors.push(err643);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "evidence.commit_timeout") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("evidence.commit_timeout" !== data.key) {
              const err644 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/97/properties/key/const",
                keyword: "const",
                params: { allowedValue: "evidence.commit_timeout" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err644];
              } else {
                vErrors.push(err644);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err645 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/97/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err645];
            } else {
              vErrors.push(err645);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data385 = data.value;
            if (typeof data385 === "string") {
              if (!pattern19.test(data385)) {
                const err646 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err646];
                } else {
                  vErrors.push(err646);
                }
                errors++;
              }
            } else {
              const err647 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err647];
              } else {
                vErrors.push(err647);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "evidence.journal.max_bytes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("evidence.journal.max_bytes" !== data.key) {
              const err648 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/98/properties/key/const",
                keyword: "const",
                params: { allowedValue: "evidence.journal.max_bytes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err648];
              } else {
                vErrors.push(err648);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err649 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/98/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err649];
            } else {
              vErrors.push(err649);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data388 = data.value;
            if (!(typeof data388 == "number" && !(data388 % 1) && !isNaN(data388) && isFinite(data388))) {
              const err650 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/98/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err650];
              } else {
                vErrors.push(err650);
              }
              errors++;
            }
            if (typeof data388 == "number" && isFinite(data388)) {
              if (data388 > 9007199254740991 || isNaN(data388)) {
                const err651 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/98/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err651];
                } else {
                  vErrors.push(err651);
                }
                errors++;
              }
              if (data388 < 1 || isNaN(data388)) {
                const err652 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/98/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err652];
                } else {
                  vErrors.push(err652);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "evidence.journal.ingest_interval") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("evidence.journal.ingest_interval" !== data.key) {
              const err653 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/99/properties/key/const",
                keyword: "const",
                params: { allowedValue: "evidence.journal.ingest_interval" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err653];
              } else {
                vErrors.push(err653);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err654 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/99/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err654];
            } else {
              vErrors.push(err654);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data391 = data.value;
            if (typeof data391 === "string") {
              if (!pattern19.test(data391)) {
                const err655 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err655];
                } else {
                  vErrors.push(err655);
                }
                errors++;
              }
            } else {
              const err656 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err656];
              } else {
                vErrors.push(err656);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "reconcile.interval") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("reconcile.interval" !== data.key) {
              const err657 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/100/properties/key/const",
                keyword: "const",
                params: { allowedValue: "reconcile.interval" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err657];
              } else {
                vErrors.push(err657);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err658 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/100/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err658];
            } else {
              vErrors.push(err658);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data394 = data.value;
            if (typeof data394 === "string") {
              if (!pattern33.test(data394)) {
                const err659 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
                  },
                  message:
                    'must match pattern "' +
                    "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err659];
                } else {
                  vErrors.push(err659);
                }
                errors++;
              }
            } else {
              const err660 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:ScheduleDuration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err660];
              } else {
                vErrors.push(err660);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "recovery.boot_deadline") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("recovery.boot_deadline" !== data.key) {
              const err661 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/101/properties/key/const",
                keyword: "const",
                params: { allowedValue: "recovery.boot_deadline" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err661];
              } else {
                vErrors.push(err661);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err662 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/101/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err662];
            } else {
              vErrors.push(err662);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data397 = data.value;
            if (typeof data397 === "string") {
              if (!pattern19.test(data397)) {
                const err663 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err663];
                } else {
                  vErrors.push(err663);
                }
                errors++;
              }
            } else {
              const err664 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err664];
              } else {
                vErrors.push(err664);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "outbox.relay_interval") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("outbox.relay_interval" !== data.key) {
              const err665 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/102/properties/key/const",
                keyword: "const",
                params: { allowedValue: "outbox.relay_interval" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err665];
              } else {
                vErrors.push(err665);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err666 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/102/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err666];
            } else {
              vErrors.push(err666);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data400 = data.value;
            if (typeof data400 === "string") {
              if (!pattern19.test(data400)) {
                const err667 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err667];
                } else {
                  vErrors.push(err667);
                }
                errors++;
              }
            } else {
              const err668 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err668];
              } else {
                vErrors.push(err668);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "outbox.stale_after") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("outbox.stale_after" !== data.key) {
              const err669 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/103/properties/key/const",
                keyword: "const",
                params: { allowedValue: "outbox.stale_after" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err669];
              } else {
                vErrors.push(err669);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err670 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/103/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err670];
            } else {
              vErrors.push(err670);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data403 = data.value;
            if (typeof data403 === "string") {
              if (!pattern19.test(data403)) {
                const err671 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err671];
                } else {
                  vErrors.push(err671);
                }
                errors++;
              }
            } else {
              const err672 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err672];
              } else {
                vErrors.push(err672);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "outbox.retention") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("outbox.retention" !== data.key) {
              const err673 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/104/properties/key/const",
                keyword: "const",
                params: { allowedValue: "outbox.retention" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err673];
              } else {
                vErrors.push(err673);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err674 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/104/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err674];
            } else {
              vErrors.push(err674);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data406 = data.value;
            if (typeof data406 === "string") {
              if (!pattern19.test(data406)) {
                const err675 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err675];
                } else {
                  vErrors.push(err675);
                }
                errors++;
              }
            } else {
              const err676 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err676];
              } else {
                vErrors.push(err676);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "retention.transcripts") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("retention.transcripts" !== data.key) {
              const err677 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/105/properties/key/const",
                keyword: "const",
                params: { allowedValue: "retention.transcripts" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err677];
              } else {
                vErrors.push(err677);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err678 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/105/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err678];
            } else {
              vErrors.push(err678);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data409 = data.value;
            if (typeof data409 === "string") {
              if (!pattern19.test(data409)) {
                const err679 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err679];
                } else {
                  vErrors.push(err679);
                }
                errors++;
              }
            } else {
              const err680 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err680];
              } else {
                vErrors.push(err680);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "retention.summaries") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("retention.summaries" !== data.key) {
              const err681 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/106/properties/key/const",
                keyword: "const",
                params: { allowedValue: "retention.summaries" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err681];
              } else {
                vErrors.push(err681);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err682 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/106/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err682];
            } else {
              vErrors.push(err682);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data412 = data.value;
            if (typeof data412 === "string") {
              if (!pattern75.test(data412)) {
                const err683 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/106/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
                  message: 'must match pattern "' + "^(forever|[0-9]+(ms|s|m|h|d|mo))$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err683];
                } else {
                  vErrors.push(err683);
                }
                errors++;
              }
            } else {
              const err684 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/106/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err684];
              } else {
                vErrors.push(err684);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "observability.capture_content") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("observability.capture_content" !== data.key) {
              const err685 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/107/properties/key/const",
                keyword: "const",
                params: { allowedValue: "observability.capture_content" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err685];
              } else {
                vErrors.push(err685);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err686 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/107/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err686];
            } else {
              vErrors.push(err686);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err687 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/107/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err687];
              } else {
                vErrors.push(err687);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "observability.trace_retention") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("observability.trace_retention" !== data.key) {
              const err688 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/108/properties/key/const",
                keyword: "const",
                params: { allowedValue: "observability.trace_retention" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err688];
              } else {
                vErrors.push(err688);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err689 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/108/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err689];
            } else {
              vErrors.push(err689);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data418 = data.value;
            if (typeof data418 === "string") {
              if (!pattern19.test(data418)) {
                const err690 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err690];
                } else {
                  vErrors.push(err690);
                }
                errors++;
              }
            } else {
              const err691 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err691];
              } else {
                vErrors.push(err691);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "usage.quota.stale_after") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("usage.quota.stale_after" !== data.key) {
              const err692 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/109/properties/key/const",
                keyword: "const",
                params: { allowedValue: "usage.quota.stale_after" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err692];
              } else {
                vErrors.push(err692);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err693 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/109/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err693];
            } else {
              vErrors.push(err693);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data421 = data.value;
            if (typeof data421 === "string") {
              if (!pattern19.test(data421)) {
                const err694 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Duration:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                  message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err694];
                } else {
                  vErrors.push(err694);
                }
                errors++;
              }
            } else {
              const err695 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Duration:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err695];
              } else {
                vErrors.push(err695);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "ledger.chain") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("ledger.chain" !== data.key) {
              const err696 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/110/properties/key/const",
                keyword: "const",
                params: { allowedValue: "ledger.chain" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err696];
              } else {
                vErrors.push(err696);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err697 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/110/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err697];
            } else {
              vErrors.push(err697);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data424 = data.value;
            if (typeof data424 !== "string") {
              const err698 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/110/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err698];
              } else {
                vErrors.push(err698);
              }
              errors++;
            }
            if (!(data424 === "off" || data424 === "on")) {
              const err699 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/110/properties/value/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[110].properties.value.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err699];
              } else {
                vErrors.push(err699);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "artifacts.root") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("artifacts.root" !== data.key) {
              const err700 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/111/properties/key/const",
                keyword: "const",
                params: { allowedValue: "artifacts.root" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err700];
              } else {
                vErrors.push(err700);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err701 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/111/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err701];
            } else {
              vErrors.push(err701);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data427 = data.value;
            if (typeof data427 === "string") {
              if (func3(data427) < 1) {
                const err702 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/111/properties/value/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err702];
                } else {
                  vErrors.push(err702);
                }
                errors++;
              }
            } else {
              const err703 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/111/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err703];
              } else {
                vErrors.push(err703);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "project.configuration") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("project.configuration" !== data.key) {
              const err704 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/112/properties/key/const",
                keyword: "const",
                params: { allowedValue: "project.configuration" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err704];
              } else {
                vErrors.push(err704);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err705 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/112/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err705];
            } else {
              vErrors.push(err705);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data430 = data.value;
            if (typeof data430 === "string") {
              if (!pattern4.test(data430)) {
                const err706 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err706];
                } else {
                  vErrors.push(err706);
                }
                errors++;
              }
            } else {
              const err707 = {
                instancePath: instancePath + "/value",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err707];
              } else {
                vErrors.push(err707);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.local.endpoint") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("decide.local.endpoint" !== data.key) {
              const err708 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/113/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.local.endpoint" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err708];
              } else {
                vErrors.push(err708);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err709 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/113/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err709];
            } else {
              vErrors.push(err709);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data433 = data.value;
            if (typeof data433 === "string") {
              if (!pattern79.test(data433)) {
                const err710 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/113/properties/value/pattern",
                  keyword: "pattern",
                  params: { pattern: "^https?://[^\\s]+$" },
                  message: 'must match pattern "' + "^https?://[^\\s]+$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err710];
                } else {
                  vErrors.push(err710);
                }
                errors++;
              }
            } else {
              const err711 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/113/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err711];
              } else {
                vErrors.push(err711);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.local.model") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("decide.local.model" !== data.key) {
              const err712 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/114/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.local.model" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err712];
              } else {
                vErrors.push(err712);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err713 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/114/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err713];
            } else {
              vErrors.push(err713);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data436 = data.value;
            if (typeof data436 === "string") {
              if (func3(data436) < 1) {
                const err714 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/114/properties/value/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err714];
                } else {
                  vErrors.push(err714);
                }
                errors++;
              }
            } else {
              const err715 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/114/properties/value/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err715];
              } else {
                vErrors.push(err715);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.chains.{kind}") {
        const _errs722 = errors;
        let valid365 = false;
        let passing6 = null;
        const _errs723 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err716 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/115/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err716];
            } else {
              vErrors.push(err716);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data438 = data.value;
            if (data438 && typeof data438 == "object" && !Array.isArray(data438)) {
              for (const key32 in data438) {
                if (!pattern7.test(key32)) {
                  const err717 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/115/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key32 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err717];
                  } else {
                    vErrors.push(err717);
                  }
                  errors++;
                }
              }
              for (const key33 in data438) {
                if (pattern7.test(key33)) {
                  let data439 = data438[key33];
                  if (Array.isArray(data439)) {
                    const len20 = data439.length;
                    for (let i35 = 0; i35 < len20; i35++) {
                      let data440 = data439[i35];
                      if (typeof data440 === "string") {
                        if (!pattern18.test(data440)) {
                          const err718 = {
                            instancePath:
                              instancePath + "/value/" + key33.replace(/~/g, "~0").replace(/\//g, "~1") + "/" + i35,
                            schemaPath:
                              "#/oneOf/115/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err718];
                          } else {
                            vErrors.push(err718);
                          }
                          errors++;
                        }
                      } else {
                        const err719 = {
                          instancePath:
                            instancePath + "/value/" + key33.replace(/~/g, "~0").replace(/\//g, "~1") + "/" + i35,
                          schemaPath:
                            "#/oneOf/115/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err719];
                        } else {
                          vErrors.push(err719);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err720 = {
                      instancePath: instancePath + "/value/" + key33.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/115/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err720];
                    } else {
                      vErrors.push(err720);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err721 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/115/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err721];
              } else {
                vErrors.push(err721);
              }
              errors++;
            }
          }
        }
        var _valid6 = _errs723 === errors;
        if (_valid6) {
          valid365 = true;
          passing6 = 0;
          var props7 = {};
          props7.member = true;
          props7.value = true;
        }
        const _errs731 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err722 = {
              instancePath,
              schemaPath: "#/oneOf/115/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err722];
            } else {
              vErrors.push(err722);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data441 = data.member;
            if (typeof data441 === "string") {
              if (!pattern7.test(data441)) {
                const err723 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/115/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err723];
                } else {
                  vErrors.push(err723);
                }
                errors++;
              }
            } else {
              const err724 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/115/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err724];
              } else {
                vErrors.push(err724);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data442 = data.value;
            if (Array.isArray(data442)) {
              const len21 = data442.length;
              for (let i36 = 0; i36 < len21; i36++) {
                let data443 = data442[i36];
                if (typeof data443 === "string") {
                  if (!pattern18.test(data443)) {
                    const err725 = {
                      instancePath: instancePath + "/value/" + i36,
                      schemaPath: "#/oneOf/115/oneOf/1/properties/value/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err725];
                    } else {
                      vErrors.push(err725);
                    }
                    errors++;
                  }
                } else {
                  const err726 = {
                    instancePath: instancePath + "/value/" + i36,
                    schemaPath: "#/oneOf/115/oneOf/1/properties/value/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err726];
                  } else {
                    vErrors.push(err726);
                  }
                  errors++;
                }
              }
            } else {
              const err727 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/115/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err727];
              } else {
                vErrors.push(err727);
              }
              errors++;
            }
          }
        }
        var _valid6 = _errs731 === errors;
        if (_valid6 && valid365) {
          valid365 = false;
          passing6 = [passing6, 1];
        } else {
          if (_valid6) {
            valid365 = true;
            passing6 = 1;
            if (props7 !== true) {
              props7 = props7 || {};
              props7.member = true;
              props7.value = true;
            }
          }
        }
        if (!valid365) {
          const err728 = {
            instancePath,
            schemaPath: "#/oneOf/115/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing6 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err728];
          } else {
            vErrors.push(err728);
          }
          errors++;
        } else {
          errors = _errs722;
          if (vErrors !== null) {
            if (_errs722) {
              vErrors.length = _errs722;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props7 !== true) {
            props7 = props7 || {};
            props7.key = true;
          }
          if (data.key !== undefined) {
            if ("decide.chains.{kind}" !== data.key) {
              const err729 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/115/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.chains.{kind}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err729];
              } else {
                vErrors.push(err729);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.thresholds.{kind}") {
        const _errs740 = errors;
        let valid375 = false;
        let passing7 = null;
        const _errs741 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err730 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/116/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err730];
            } else {
              vErrors.push(err730);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data446 = data.value;
            if (data446 && typeof data446 == "object" && !Array.isArray(data446)) {
              for (const key34 in data446) {
                if (!pattern7.test(key34)) {
                  const err731 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/116/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key34 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err731];
                  } else {
                    vErrors.push(err731);
                  }
                  errors++;
                }
              }
              for (const key35 in data446) {
                if (pattern7.test(key35)) {
                  let data447 = data446[key35];
                  if (typeof data447 == "number" && isFinite(data447)) {
                    if (data447 > 1 || isNaN(data447)) {
                      const err732 = {
                        instancePath: instancePath + "/value/" + key35.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/116/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 1 },
                        message: "must be <= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err732];
                      } else {
                        vErrors.push(err732);
                      }
                      errors++;
                    }
                    if (data447 < 0 || isNaN(data447)) {
                      const err733 = {
                        instancePath: instancePath + "/value/" + key35.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/oneOf/116/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err733];
                      } else {
                        vErrors.push(err733);
                      }
                      errors++;
                    }
                  } else {
                    const err734 = {
                      instancePath: instancePath + "/value/" + key35.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/oneOf/116/oneOf/0/properties/value/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                      keyword: "type",
                      params: { type: "number" },
                      message: "must be number",
                    };
                    if (vErrors === null) {
                      vErrors = [err734];
                    } else {
                      vErrors.push(err734);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err735 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/116/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err735];
              } else {
                vErrors.push(err735);
              }
              errors++;
            }
          }
        }
        var _valid7 = _errs741 === errors;
        if (_valid7) {
          valid375 = true;
          passing7 = 0;
          var props8 = {};
          props8.member = true;
          props8.value = true;
        }
        const _errs747 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err736 = {
              instancePath,
              schemaPath: "#/oneOf/116/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err736];
            } else {
              vErrors.push(err736);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data448 = data.member;
            if (typeof data448 === "string") {
              if (!pattern7.test(data448)) {
                const err737 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/116/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err737];
                } else {
                  vErrors.push(err737);
                }
                errors++;
              }
            } else {
              const err738 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/116/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err738];
              } else {
                vErrors.push(err738);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            let data449 = data.value;
            if (typeof data449 == "number" && isFinite(data449)) {
              if (data449 > 1 || isNaN(data449)) {
                const err739 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/116/oneOf/1/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 1 },
                  message: "must be <= 1",
                };
                if (vErrors === null) {
                  vErrors = [err739];
                } else {
                  vErrors.push(err739);
                }
                errors++;
              }
              if (data449 < 0 || isNaN(data449)) {
                const err740 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/116/oneOf/1/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err740];
                } else {
                  vErrors.push(err740);
                }
                errors++;
              }
            } else {
              const err741 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/116/oneOf/1/properties/value/type",
                keyword: "type",
                params: { type: "number" },
                message: "must be number",
              };
              if (vErrors === null) {
                vErrors = [err741];
              } else {
                vErrors.push(err741);
              }
              errors++;
            }
          }
        }
        var _valid7 = _errs747 === errors;
        if (_valid7 && valid375) {
          valid375 = false;
          passing7 = [passing7, 1];
        } else {
          if (_valid7) {
            valid375 = true;
            passing7 = 1;
            if (props8 !== true) {
              props8 = props8 || {};
              props8.member = true;
              props8.value = true;
            }
          }
        }
        if (!valid375) {
          const err742 = {
            instancePath,
            schemaPath: "#/oneOf/116/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing7 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err742];
          } else {
            vErrors.push(err742);
          }
          errors++;
        } else {
          errors = _errs740;
          if (vErrors !== null) {
            if (_errs740) {
              vErrors.length = _errs740;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props8 !== true) {
            props8 = props8 || {};
            props8.key = true;
          }
          if (data.key !== undefined) {
            if ("decide.thresholds.{kind}" !== data.key) {
              const err743 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/116/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.thresholds.{kind}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err743];
              } else {
                vErrors.push(err743);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.ship_gate.quorum_voters") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("decide.ship_gate.quorum_voters" !== data.key) {
              const err744 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/117/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.ship_gate.quorum_voters" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err744];
              } else {
                vErrors.push(err744);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err745 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/117/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err745];
            } else {
              vErrors.push(err745);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data453 = data.value;
            if (!(typeof data453 == "number" && !(data453 % 1) && !isNaN(data453) && isFinite(data453))) {
              const err746 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/117/properties/value/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err746];
              } else {
                vErrors.push(err746);
              }
              errors++;
            }
            if (typeof data453 == "number" && isFinite(data453)) {
              if (data453 > 9007199254740991 || isNaN(data453)) {
                const err747 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/117/properties/value/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err747];
                } else {
                  vErrors.push(err747);
                }
                errors++;
              }
              if (data453 < 1 || isNaN(data453)) {
                const err748 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/oneOf/117/properties/value/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err748];
                } else {
                  vErrors.push(err748);
                }
                errors++;
              }
            }
          }
        }
      } else if (tag0 === "auth.allow_token_in_sandbox.claude") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("auth.allow_token_in_sandbox.claude" !== data.key) {
              const err749 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/118/properties/key/const",
                keyword: "const",
                params: { allowedValue: "auth.allow_token_in_sandbox.claude" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err749];
              } else {
                vErrors.push(err749);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err750 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/118/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err750];
            } else {
              vErrors.push(err750);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err751 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/118/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err751];
              } else {
                vErrors.push(err751);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "auth.allow_token_in_sandbox.codex") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("auth.allow_token_in_sandbox.codex" !== data.key) {
              const err752 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/119/properties/key/const",
                keyword: "const",
                params: { allowedValue: "auth.allow_token_in_sandbox.codex" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err752];
              } else {
                vErrors.push(err752);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err753 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/119/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err753];
            } else {
              vErrors.push(err753);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err754 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/119/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err754];
              } else {
                vErrors.push(err754);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "auth.allow_token_in_sandbox.agy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("auth.allow_token_in_sandbox.agy" !== data.key) {
              const err755 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/120/properties/key/const",
                keyword: "const",
                params: { allowedValue: "auth.allow_token_in_sandbox.agy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err755];
              } else {
                vErrors.push(err755);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err756 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/120/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err756];
            } else {
              vErrors.push(err756);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err757 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/120/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err757];
              } else {
                vErrors.push(err757);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "decide.hosted.enabled") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.key !== undefined) {
            if ("decide.hosted.enabled" !== data.key) {
              const err758 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/121/properties/key/const",
                keyword: "const",
                params: { allowedValue: "decide.hosted.enabled" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err758];
              } else {
                vErrors.push(err758);
              }
              errors++;
            }
          }
          if (data.member !== undefined) {
            const err759 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/121/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err759];
            } else {
              vErrors.push(err759);
            }
            errors++;
          }
          if (data.value !== undefined) {
            if (typeof data.value !== "boolean") {
              const err760 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/121/properties/value/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err760];
              } else {
                vErrors.push(err760);
              }
              errors++;
            }
          }
        }
      } else if (tag0 === "policy.widen.{ruleId}") {
        const _errs774 = errors;
        let valid391 = false;
        let passing8 = null;
        const _errs775 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member !== undefined) {
            const err761 = {
              instancePath: instancePath + "/member",
              schemaPath: "#/oneOf/122/oneOf/0/properties/member/false schema",
              keyword: "false schema",
              params: {},
              message: "boolean schema is false",
            };
            if (vErrors === null) {
              vErrors = [err761];
            } else {
              vErrors.push(err761);
            }
            errors++;
          }
          if (data.value !== undefined) {
            let data467 = data.value;
            if (data467 && typeof data467 == "object" && !Array.isArray(data467)) {
              for (const key36 in data467) {
                if (!pattern7.test(key36)) {
                  const err762 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/oneOf/122/oneOf/0/properties/value/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key36 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err762];
                  } else {
                    vErrors.push(err762);
                  }
                  errors++;
                }
              }
              for (const key37 in data467) {
                if (pattern7.test(key37)) {
                  if (
                    !validate26(data467[key37], {
                      instancePath: instancePath + "/value/" + key37.replace(/~/g, "~0").replace(/\//g, "~1"),
                      parentData: data467,
                      parentDataProperty: key37,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
                    errors = vErrors.length;
                  }
                }
              }
            } else {
              const err763 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/oneOf/122/oneOf/0/properties/value/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err763];
              } else {
                vErrors.push(err763);
              }
              errors++;
            }
          }
        }
        var _valid8 = _errs775 === errors;
        if (_valid8) {
          valid391 = true;
          passing8 = 0;
          var props10 = {};
          props10.member = true;
          props10.value = true;
        }
        const _errs780 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.member === undefined) {
            const err764 = {
              instancePath,
              schemaPath: "#/oneOf/122/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "member" },
              message: "must have required property '" + "member" + "'",
            };
            if (vErrors === null) {
              vErrors = [err764];
            } else {
              vErrors.push(err764);
            }
            errors++;
          }
          if (data.member !== undefined) {
            let data469 = data.member;
            if (typeof data469 === "string") {
              if (!pattern7.test(data469)) {
                const err765 = {
                  instancePath: instancePath + "/member",
                  schemaPath: "#/oneOf/122/oneOf/1/properties/member/pattern",
                  keyword: "pattern",
                  params: {
                    pattern:
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
                  },
                  message:
                    'must match pattern "' +
                    "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
                    '"',
                };
                if (vErrors === null) {
                  vErrors = [err765];
                } else {
                  vErrors.push(err765);
                }
                errors++;
              }
            } else {
              const err766 = {
                instancePath: instancePath + "/member",
                schemaPath: "#/oneOf/122/oneOf/1/properties/member/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err766];
              } else {
                vErrors.push(err766);
              }
              errors++;
            }
          }
          if (data.value !== undefined) {
            if (
              !validate26(data.value, {
                instancePath: instancePath + "/value",
                parentData: data,
                parentDataProperty: "value",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
              errors = vErrors.length;
            }
          }
        }
        var _valid8 = _errs780 === errors;
        if (_valid8 && valid391) {
          valid391 = false;
          passing8 = [passing8, 1];
        } else {
          if (_valid8) {
            valid391 = true;
            passing8 = 1;
            if (props10 !== true) {
              props10 = props10 || {};
              props10.member = true;
              props10.value = true;
            }
          }
        }
        if (!valid391) {
          const err767 = {
            instancePath,
            schemaPath: "#/oneOf/122/oneOf",
            keyword: "oneOf",
            params: { passingSchemas: passing8 },
            message: "must match exactly one schema in oneOf",
          };
          if (vErrors === null) {
            vErrors = [err767];
          } else {
            vErrors.push(err767);
          }
          errors++;
        } else {
          errors = _errs774;
          if (vErrors !== null) {
            if (_errs774) {
              vErrors.length = _errs774;
            } else {
              vErrors = null;
            }
          }
        }
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (props10 !== true) {
            props10 = props10 || {};
            props10.key = true;
          }
          if (data.key !== undefined) {
            if ("policy.widen.{ruleId}" !== data.key) {
              const err768 = {
                instancePath: instancePath + "/key",
                schemaPath: "#/oneOf/122/properties/key/const",
                keyword: "const",
                params: { allowedValue: "policy.widen.{ruleId}" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err768];
              } else {
                vErrors.push(err768);
              }
              errors++;
            }
          }
        }
      } else {
        const err769 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "key", tagValue: tag0 },
          message: 'value of tag "key" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err769];
        } else {
          vErrors.push(err769);
        }
        errors++;
      }
    } else {
      const err770 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "key", tagValue: tag0 },
        message: 'tag "key" must be string',
      };
      if (vErrors === null) {
        vErrors = [err770];
      } else {
        vErrors.push(err770);
      }
      errors++;
    }
  } else {
    const err771 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err771];
    } else {
      vErrors.push(err771);
    }
    errors++;
  }
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateInstanceSettingsExplainRequest = validate29;
const schema105 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:InstanceSettingsExplainRequest:1",
  title: "InstanceSettingsExplainRequest",
  description: "Select an instance setting for the owner, optionally for a specific machine.",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["key"],
  properties: {
    machineId: { $ref: "urn:factory:common:Id:1" },
    key: {
      type: "string",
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
        "session.tools",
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
    member: { type: "string" },
  },
  anyOf: [
    { properties: { member: false } },
    {
      properties: {
        key: { const: "project.work_types.{id}.pack_version" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "pack.work_type.{id}.migrate_in_flight" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "promotion.strategy.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "work_type.{id}.loop_caps.{edge}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "user.model_profiles.{id}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "project.bindings.{role}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "decide.chains.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "decide.thresholds.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
  ],
};
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:InstanceSettingsExplainRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate29.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  const _errs2 = errors;
  let valid0 = false;
  const _errs3 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.member !== undefined) {
      const err0 = {
        instancePath: instancePath + "/member",
        schemaPath: "#/anyOf/0/properties/member/false schema",
        keyword: "false schema",
        params: {},
        message: "boolean schema is false",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  }
  var _valid0 = _errs3 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    var props0 = {};
    props0.member = true;
  }
  const _errs4 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("project.work_types.{id}.pack_version" !== data.key) {
        const err1 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/1/properties/key/const",
          keyword: "const",
          params: { allowedValue: "project.work_types.{id}.pack_version" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data2 = data.member;
      if (typeof data2 === "string") {
        if (!pattern7.test(data2)) {
          const err2 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/1/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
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
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/1/properties/member/type",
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
  }
  var _valid0 = _errs4 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs8 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("pack.work_type.{id}.migrate_in_flight" !== data.key) {
        const err4 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/2/properties/key/const",
          keyword: "const",
          params: { allowedValue: "pack.work_type.{id}.migrate_in_flight" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data4 = data.member;
      if (typeof data4 === "string") {
        if (!pattern7.test(data4)) {
          const err5 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/2/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
      } else {
        const err6 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/2/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs8 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs12 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("promotion.strategy.{kind}" !== data.key) {
        const err7 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/3/properties/key/const",
          keyword: "const",
          params: { allowedValue: "promotion.strategy.{kind}" },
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
    if (data.member !== undefined) {
      let data6 = data.member;
      if (typeof data6 === "string") {
        if (!pattern7.test(data6)) {
          const err8 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/3/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
      } else {
        const err9 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/3/properties/member/type",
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
    }
  }
  var _valid0 = _errs12 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs16 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("work_type.{id}.loop_caps.{edge}" !== data.key) {
        const err10 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/4/properties/key/const",
          keyword: "const",
          params: { allowedValue: "work_type.{id}.loop_caps.{edge}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data8 = data.member;
      if (typeof data8 === "string") {
        if (!pattern21.test(data8)) {
          const err11 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/4/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/4/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs16 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs20 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("user.model_profiles.{id}" !== data.key) {
        const err13 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/5/properties/key/const",
          keyword: "const",
          params: { allowedValue: "user.model_profiles.{id}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data10 = data.member;
      if (typeof data10 === "string") {
        if (!pattern7.test(data10)) {
          const err14 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/5/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/5/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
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
  var _valid0 = _errs20 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs24 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("project.bindings.{role}" !== data.key) {
        const err16 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/6/properties/key/const",
          keyword: "const",
          params: { allowedValue: "project.bindings.{role}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data12 = data.member;
      if (typeof data12 === "string") {
        if (!pattern7.test(data12)) {
          const err17 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/6/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
      } else {
        const err18 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/6/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs24 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs28 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("decide.chains.{kind}" !== data.key) {
        const err19 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/7/properties/key/const",
          keyword: "const",
          params: { allowedValue: "decide.chains.{kind}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data14 = data.member;
      if (typeof data14 === "string") {
        if (!pattern7.test(data14)) {
          const err20 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/7/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/7/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs28 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs32 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("decide.thresholds.{kind}" !== data.key) {
        const err22 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/8/properties/key/const",
          keyword: "const",
          params: { allowedValue: "decide.thresholds.{kind}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data16 = data.member;
      if (typeof data16 === "string") {
        if (!pattern7.test(data16)) {
          const err23 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/8/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
      } else {
        const err24 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/8/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err24];
        } else {
          vErrors.push(err24);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs32 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  if (!valid0) {
    const err25 = {
      instancePath,
      schemaPath: "#/anyOf",
      keyword: "anyOf",
      params: {},
      message: "must match a schema in anyOf",
    };
    if (vErrors === null) {
      vErrors = [err25];
    } else {
      vErrors.push(err25);
    }
    errors++;
  } else {
    errors = _errs2;
    if (vErrors !== null) {
      if (_errs2) {
        vErrors.length = _errs2;
      } else {
        vErrors = null;
      }
    }
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key === undefined) {
      const err26 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "key" },
        message: "must have required property '" + "key" + "'",
      };
      if (vErrors === null) {
        vErrors = [err26];
      } else {
        vErrors.push(err26);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "machineId" || key0 === "key" || key0 === "member")) {
        const err27 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.machineId !== undefined) {
      let data17 = data.machineId;
      if (typeof data17 === "string") {
        if (!pattern4.test(data17)) {
          const err28 = {
            instancePath: instancePath + "/machineId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err28];
          } else {
            vErrors.push(err28);
          }
          errors++;
        }
      } else {
        const err29 = {
          instancePath: instancePath + "/machineId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err29];
        } else {
          vErrors.push(err29);
        }
        errors++;
      }
    }
    if (data.key !== undefined) {
      let data18 = data.key;
      if (typeof data18 !== "string") {
        const err30 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/properties/key/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err30];
        } else {
          vErrors.push(err30);
        }
        errors++;
      }
      if (
        !(
          data18 === "project.skills.follow" ||
          data18 === "project.skills.source" ||
          data18 === "runtime.resolve_at" ||
          data18 === "project.work_types.{id}.pack_version" ||
          data18 === "pack.work_type.{id}.migrate_in_flight" ||
          data18 === "promotion.strategy.{kind}" ||
          data18 === "machine.release.channel" ||
          data18 === "project.release.allow_canary" ||
          data18 === "user.release.canary_scope" ||
          data18 === "user.release.promote_after" ||
          data18 === "user.release.rollback_on" ||
          data18 === "user.release.auto_rollback" ||
          data18 === "user.release.max_live_builds" ||
          data18 === "user.evals.schedule" ||
          data18 === "providers.cli_update_cadence" ||
          data18 === "contracts.supported_majors" ||
          data18 === "machine.parallelism.max_sessions" ||
          data18 === "machine.parallelism.provider.claude" ||
          data18 === "machine.parallelism.provider.codex" ||
          data18 === "machine.parallelism.provider.agy" ||
          data18 === "machine.concurrency.communicator_reserve" ||
          data18 === "user.parallelism.global_max" ||
          data18 === "project.parallelism.max_sessions" ||
          data18 === "project.parallelism.per_item" ||
          data18 === "leases.max_wait_hold" ||
          data18 === "items.max_lineage_depth" ||
          data18 === "work_type.{id}.loop_caps.{edge}" ||
          data18 === "limits.max_transitions" ||
          data18 === "poc.box_action" ||
          data18 === "poc.time_box" ||
          data18 === "bug.needs_info.auto_close_after" ||
          data18 === "intake.self_improvement.enabled" ||
          data18 === "project.intake.untrusted_comments" ||
          data18 === "project.missing_credential.route" ||
          data18 === "project.release.on_partial" ||
          data18 === "project.incident.auto_rollback" ||
          data18 === "run.turns_per_history" ||
          data18 === "run.idle_sandbox_ttl" ||
          data18 === "run.max_recoveries" ||
          data18 === "run.on_backbone_unavailable" ||
          data18 === "item.history_soft_limit" ||
          data18 === "pack.runs.resume_policy" ||
          data18 === "channel.delivery" ||
          data18 === "redirect_on_dead_addressee" ||
          data18 === "channel.ask_deadline" ||
          data18 === "channel.spawn_on_ask" ||
          data18 === "project.channel.steer_from_roles" ||
          data18 === "project.steer.verify" ||
          data18 === "project.steer.on_violation" ||
          data18 === "user.attach.default_mode" ||
          data18 === "project.attach.interactive_allowed" ||
          data18 === "machine.attach.transport" ||
          data18 === "user.communication.steer_confirm" ||
          data18 === "communicator.live_checkin" ||
          data18 === "spend.warn_thresholds" ||
          data18 === "spend.hard_cap" ||
          data18 === "session.skills" ||
          data18 === "session.tools" ||
          data18 === "check_in.triggers" ||
          data18 === "human_step.remind_schedule" ||
          data18 === "machine.providers.claude.cli_version" ||
          data18 === "machine.providers.codex.cli_version" ||
          data18 === "machine.providers.agy.cli_version" ||
          data18 === "machine.providers.claude.self_test" ||
          data18 === "machine.providers.codex.self_test" ||
          data18 === "machine.providers.agy.self_test" ||
          data18 === "machine.providers.claude" ||
          data18 === "machine.providers.codex" ||
          data18 === "machine.providers.agy" ||
          data18 === "machine.capabilities" ||
          data18 === "user.model_profiles.{id}" ||
          data18 === "project.bindings.{role}" ||
          data18 === "project.bindings.removal_mode" ||
          data18 === "failover.wait_under" ||
          data18 === "failover.on_exhausted" ||
          data18 === "project.placement" ||
          data18 === "policy.preset" ||
          data18 === "policy.hard_deny" ||
          data18 === "policy.protected_paths" ||
          data18 === "policy.approval.action_ttl" ||
          data18 === "policy.cache_max_age" ||
          data18 === "policy.approval.t2_quorum_allowed" ||
          data18 === "approvals.approver" ||
          data18 === "approvals.structured_facts_model" ||
          data18 === "project.ship_gate.policy" ||
          data18 === "project.boundary" ||
          data18 === "project.trust.sources" ||
          data18 === "taint.pinned_dependencies" ||
          data18 === "ci.tainted_mode" ||
          data18 === "project.ci.runners" ||
          data18 === "research.sensitive_web" ||
          data18 === "research.release.max_bytes" ||
          data18 === "research.trusted_origins" ||
          data18 === "policy.research.mode" ||
          data18 === "secrets.on_detect" ||
          data18 === "project.knowledge.shared_scopes" ||
          data18 === "temporal.namespace_mode" ||
          data18 === "evidence.commit_timeout" ||
          data18 === "evidence.journal.max_bytes" ||
          data18 === "evidence.journal.ingest_interval" ||
          data18 === "reconcile.interval" ||
          data18 === "recovery.boot_deadline" ||
          data18 === "outbox.relay_interval" ||
          data18 === "outbox.stale_after" ||
          data18 === "outbox.retention" ||
          data18 === "retention.transcripts" ||
          data18 === "retention.summaries" ||
          data18 === "observability.capture_content" ||
          data18 === "observability.trace_retention" ||
          data18 === "usage.quota.stale_after" ||
          data18 === "ledger.chain" ||
          data18 === "artifacts.root" ||
          data18 === "decide.local.endpoint" ||
          data18 === "decide.local.model" ||
          data18 === "decide.chains.{kind}" ||
          data18 === "decide.thresholds.{kind}" ||
          data18 === "decide.ship_gate.quorum_voters" ||
          data18 === "auth.allow_token_in_sandbox.claude" ||
          data18 === "auth.allow_token_in_sandbox.codex" ||
          data18 === "auth.allow_token_in_sandbox.agy" ||
          data18 === "decide.hosted.enabled"
        )
      ) {
        const err31 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/properties/key/enum",
          keyword: "enum",
          params: { allowedValues: schema105.properties.key.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err31];
        } else {
          vErrors.push(err31);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      if (typeof data.member !== "string") {
        const err32 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err32];
        } else {
          vErrors.push(err32);
        }
        errors++;
      }
    }
  } else {
    const err33 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err33];
    } else {
      vErrors.push(err33);
    }
    errors++;
  }
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsExplainRequest = validate30;
const schema107 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsExplainRequest:1",
  title: "SettingsExplainRequest",
  description: "Select one effective setting and optionally one member of a template key.",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["key"],
  properties: {
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    machineId: { $ref: "urn:factory:common:Id:1" },
    key: { $ref: "urn:factory:settings:SettingsKey:1" },
    member: { type: "string" },
  },
  anyOf: [
    { properties: { member: false } },
    {
      properties: {
        key: { const: "project.work_types.{id}.pack_version" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "pack.work_type.{id}.migrate_in_flight" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "promotion.strategy.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "work_type.{id}.loop_caps.{edge}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "user.model_profiles.{id}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "project.bindings.{role}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "decide.chains.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "decide.thresholds.{kind}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
    {
      properties: {
        key: { const: "policy.widen.{ruleId}" },
        member: {
          type: "string",
          pattern:
            "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
        },
      },
    },
  ],
};
const schema108 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema109 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsExplainRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate30.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  const _errs2 = errors;
  let valid0 = false;
  const _errs3 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.member !== undefined) {
      const err0 = {
        instancePath: instancePath + "/member",
        schemaPath: "#/anyOf/0/properties/member/false schema",
        keyword: "false schema",
        params: {},
        message: "boolean schema is false",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  }
  var _valid0 = _errs3 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    var props0 = {};
    props0.member = true;
  }
  const _errs4 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("project.work_types.{id}.pack_version" !== data.key) {
        const err1 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/1/properties/key/const",
          keyword: "const",
          params: { allowedValue: "project.work_types.{id}.pack_version" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data2 = data.member;
      if (typeof data2 === "string") {
        if (!pattern7.test(data2)) {
          const err2 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/1/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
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
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/1/properties/member/type",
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
  }
  var _valid0 = _errs4 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs8 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("pack.work_type.{id}.migrate_in_flight" !== data.key) {
        const err4 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/2/properties/key/const",
          keyword: "const",
          params: { allowedValue: "pack.work_type.{id}.migrate_in_flight" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data4 = data.member;
      if (typeof data4 === "string") {
        if (!pattern7.test(data4)) {
          const err5 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/2/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
      } else {
        const err6 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/2/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs8 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs12 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("promotion.strategy.{kind}" !== data.key) {
        const err7 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/3/properties/key/const",
          keyword: "const",
          params: { allowedValue: "promotion.strategy.{kind}" },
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
    if (data.member !== undefined) {
      let data6 = data.member;
      if (typeof data6 === "string") {
        if (!pattern7.test(data6)) {
          const err8 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/3/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
      } else {
        const err9 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/3/properties/member/type",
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
    }
  }
  var _valid0 = _errs12 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs16 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("work_type.{id}.loop_caps.{edge}" !== data.key) {
        const err10 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/4/properties/key/const",
          keyword: "const",
          params: { allowedValue: "work_type.{id}.loop_caps.{edge}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data8 = data.member;
      if (typeof data8 === "string") {
        if (!pattern21.test(data8)) {
          const err11 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/4/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/4/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs16 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs20 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("user.model_profiles.{id}" !== data.key) {
        const err13 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/5/properties/key/const",
          keyword: "const",
          params: { allowedValue: "user.model_profiles.{id}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data10 = data.member;
      if (typeof data10 === "string") {
        if (!pattern7.test(data10)) {
          const err14 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/5/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/5/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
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
  var _valid0 = _errs20 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs24 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("project.bindings.{role}" !== data.key) {
        const err16 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/6/properties/key/const",
          keyword: "const",
          params: { allowedValue: "project.bindings.{role}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data12 = data.member;
      if (typeof data12 === "string") {
        if (!pattern7.test(data12)) {
          const err17 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/6/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
      } else {
        const err18 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/6/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs24 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs28 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("decide.chains.{kind}" !== data.key) {
        const err19 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/7/properties/key/const",
          keyword: "const",
          params: { allowedValue: "decide.chains.{kind}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data14 = data.member;
      if (typeof data14 === "string") {
        if (!pattern7.test(data14)) {
          const err20 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/7/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/7/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs28 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs32 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("decide.thresholds.{kind}" !== data.key) {
        const err22 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/8/properties/key/const",
          keyword: "const",
          params: { allowedValue: "decide.thresholds.{kind}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data16 = data.member;
      if (typeof data16 === "string") {
        if (!pattern7.test(data16)) {
          const err23 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/8/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
      } else {
        const err24 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/8/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err24];
        } else {
          vErrors.push(err24);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs32 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  const _errs36 = errors;
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key !== undefined) {
      if ("policy.widen.{ruleId}" !== data.key) {
        const err25 = {
          instancePath: instancePath + "/key",
          schemaPath: "#/anyOf/9/properties/key/const",
          keyword: "const",
          params: { allowedValue: "policy.widen.{ruleId}" },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err25];
        } else {
          vErrors.push(err25);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      let data18 = data.member;
      if (typeof data18 === "string") {
        if (!pattern7.test(data18)) {
          const err26 = {
            instancePath: instancePath + "/member",
            schemaPath: "#/anyOf/9/properties/member/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
            },
            message:
              'must match pattern "' +
              "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
      } else {
        const err27 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/anyOf/9/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err27];
        } else {
          vErrors.push(err27);
        }
        errors++;
      }
    }
  }
  var _valid0 = _errs36 === errors;
  valid0 = valid0 || _valid0;
  if (_valid0) {
    if (props0 !== true) {
      props0 = props0 || {};
      props0.key = true;
      props0.member = true;
    }
  }
  if (!valid0) {
    const err28 = {
      instancePath,
      schemaPath: "#/anyOf",
      keyword: "anyOf",
      params: {},
      message: "must match a schema in anyOf",
    };
    if (vErrors === null) {
      vErrors = [err28];
    } else {
      vErrors.push(err28);
    }
    errors++;
  } else {
    errors = _errs2;
    if (vErrors !== null) {
      if (_errs2) {
        vErrors.length = _errs2;
      } else {
        vErrors = null;
      }
    }
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.key === undefined) {
      const err29 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "key" },
        message: "must have required property '" + "key" + "'",
      };
      if (vErrors === null) {
        vErrors = [err29];
      } else {
        vErrors.push(err29);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "itemId" || key0 === "runId" || key0 === "machineId" || key0 === "key" || key0 === "member")) {
        const err30 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err30];
        } else {
          vErrors.push(err30);
        }
        errors++;
      }
    }
    if (data.itemId !== undefined) {
      let data19 = data.itemId;
      if (typeof data19 === "string") {
        if (!pattern4.test(data19)) {
          const err31 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err31];
          } else {
            vErrors.push(err31);
          }
          errors++;
        }
      } else {
        const err32 = {
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err32];
        } else {
          vErrors.push(err32);
        }
        errors++;
      }
    }
    if (data.runId !== undefined) {
      let data20 = data.runId;
      if (typeof data20 === "string") {
        if (!pattern4.test(data20)) {
          const err33 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err33];
          } else {
            vErrors.push(err33);
          }
          errors++;
        }
      } else {
        const err34 = {
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err34];
        } else {
          vErrors.push(err34);
        }
        errors++;
      }
    }
    if (data.machineId !== undefined) {
      let data21 = data.machineId;
      if (typeof data21 === "string") {
        if (!pattern4.test(data21)) {
          const err35 = {
            instancePath: instancePath + "/machineId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err35];
          } else {
            vErrors.push(err35);
          }
          errors++;
        }
      } else {
        const err36 = {
          instancePath: instancePath + "/machineId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err36];
        } else {
          vErrors.push(err36);
        }
        errors++;
      }
    }
    if (data.key !== undefined) {
      let data22 = data.key;
      if (typeof data22 !== "string") {
        const err37 = {
          instancePath: instancePath + "/key",
          schemaPath: "urn:factory:settings:SettingsKey:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err37];
        } else {
          vErrors.push(err37);
        }
        errors++;
      }
      if (
        !(
          data22 === "project.skills.follow" ||
          data22 === "project.skills.source" ||
          data22 === "runtime.resolve_at" ||
          data22 === "project.work_types.{id}.pack_version" ||
          data22 === "pack.work_type.{id}.migrate_in_flight" ||
          data22 === "promotion.strategy.{kind}" ||
          data22 === "machine.release.channel" ||
          data22 === "project.release.allow_canary" ||
          data22 === "user.release.canary_scope" ||
          data22 === "user.release.promote_after" ||
          data22 === "user.release.rollback_on" ||
          data22 === "user.release.auto_rollback" ||
          data22 === "user.release.max_live_builds" ||
          data22 === "user.evals.schedule" ||
          data22 === "providers.cli_update_cadence" ||
          data22 === "contracts.supported_majors" ||
          data22 === "machine.parallelism.max_sessions" ||
          data22 === "machine.parallelism.provider.claude" ||
          data22 === "machine.parallelism.provider.codex" ||
          data22 === "machine.parallelism.provider.agy" ||
          data22 === "machine.concurrency.communicator_reserve" ||
          data22 === "user.parallelism.global_max" ||
          data22 === "project.parallelism.max_sessions" ||
          data22 === "project.parallelism.per_item" ||
          data22 === "leases.max_wait_hold" ||
          data22 === "items.max_lineage_depth" ||
          data22 === "work_type.{id}.loop_caps.{edge}" ||
          data22 === "limits.max_transitions" ||
          data22 === "poc.box_action" ||
          data22 === "poc.time_box" ||
          data22 === "bug.needs_info.auto_close_after" ||
          data22 === "intake.self_improvement.enabled" ||
          data22 === "project.intake.untrusted_comments" ||
          data22 === "project.missing_credential.route" ||
          data22 === "project.release.on_partial" ||
          data22 === "project.incident.auto_rollback" ||
          data22 === "run.turns_per_history" ||
          data22 === "run.idle_sandbox_ttl" ||
          data22 === "run.max_recoveries" ||
          data22 === "run.on_backbone_unavailable" ||
          data22 === "item.history_soft_limit" ||
          data22 === "pack.runs.resume_policy" ||
          data22 === "channel.delivery" ||
          data22 === "redirect_on_dead_addressee" ||
          data22 === "channel.ask_deadline" ||
          data22 === "channel.spawn_on_ask" ||
          data22 === "project.channel.steer_from_roles" ||
          data22 === "project.steer.verify" ||
          data22 === "project.steer.on_violation" ||
          data22 === "user.attach.default_mode" ||
          data22 === "project.attach.interactive_allowed" ||
          data22 === "machine.attach.transport" ||
          data22 === "user.communication.steer_confirm" ||
          data22 === "communicator.live_checkin" ||
          data22 === "spend.warn_thresholds" ||
          data22 === "spend.hard_cap" ||
          data22 === "session.skills" ||
          data22 === "session.tools" ||
          data22 === "check_in.triggers" ||
          data22 === "human_step.remind_schedule" ||
          data22 === "machine.providers.claude.cli_version" ||
          data22 === "machine.providers.codex.cli_version" ||
          data22 === "machine.providers.agy.cli_version" ||
          data22 === "machine.providers.claude.self_test" ||
          data22 === "machine.providers.codex.self_test" ||
          data22 === "machine.providers.agy.self_test" ||
          data22 === "machine.providers.claude" ||
          data22 === "machine.providers.codex" ||
          data22 === "machine.providers.agy" ||
          data22 === "machine.capabilities" ||
          data22 === "user.model_profiles.{id}" ||
          data22 === "project.bindings.{role}" ||
          data22 === "project.bindings.removal_mode" ||
          data22 === "failover.wait_under" ||
          data22 === "failover.on_exhausted" ||
          data22 === "project.placement" ||
          data22 === "policy.preset" ||
          data22 === "policy.hard_deny" ||
          data22 === "policy.protected_paths" ||
          data22 === "policy.approval.action_ttl" ||
          data22 === "policy.cache_max_age" ||
          data22 === "policy.approval.t2_quorum_allowed" ||
          data22 === "approvals.approver" ||
          data22 === "approvals.structured_facts_model" ||
          data22 === "project.ship_gate.policy" ||
          data22 === "project.boundary" ||
          data22 === "project.trust.sources" ||
          data22 === "taint.pinned_dependencies" ||
          data22 === "ci.tainted_mode" ||
          data22 === "project.ci.runners" ||
          data22 === "research.sensitive_web" ||
          data22 === "research.release.max_bytes" ||
          data22 === "research.trusted_origins" ||
          data22 === "policy.research.mode" ||
          data22 === "secrets.on_detect" ||
          data22 === "project.knowledge.shared_scopes" ||
          data22 === "temporal.namespace_mode" ||
          data22 === "evidence.commit_timeout" ||
          data22 === "evidence.journal.max_bytes" ||
          data22 === "evidence.journal.ingest_interval" ||
          data22 === "reconcile.interval" ||
          data22 === "recovery.boot_deadline" ||
          data22 === "outbox.relay_interval" ||
          data22 === "outbox.stale_after" ||
          data22 === "outbox.retention" ||
          data22 === "retention.transcripts" ||
          data22 === "retention.summaries" ||
          data22 === "observability.capture_content" ||
          data22 === "observability.trace_retention" ||
          data22 === "usage.quota.stale_after" ||
          data22 === "ledger.chain" ||
          data22 === "artifacts.root" ||
          data22 === "project.configuration" ||
          data22 === "decide.local.endpoint" ||
          data22 === "decide.local.model" ||
          data22 === "decide.chains.{kind}" ||
          data22 === "decide.thresholds.{kind}" ||
          data22 === "decide.ship_gate.quorum_voters" ||
          data22 === "auth.allow_token_in_sandbox.claude" ||
          data22 === "auth.allow_token_in_sandbox.codex" ||
          data22 === "auth.allow_token_in_sandbox.agy" ||
          data22 === "decide.hosted.enabled" ||
          data22 === "policy.widen.{ruleId}"
        )
      ) {
        const err38 = {
          instancePath: instancePath + "/key",
          schemaPath: "urn:factory:settings:SettingsKey:1/enum",
          keyword: "enum",
          params: { allowedValues: schema32.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err38];
        } else {
          vErrors.push(err38);
        }
        errors++;
      }
    }
    if (data.member !== undefined) {
      if (typeof data.member !== "string") {
        const err39 = {
          instancePath: instancePath + "/member",
          schemaPath: "#/properties/member/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err39];
        } else {
          vErrors.push(err39);
        }
        errors++;
      }
    }
  } else {
    const err40 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err40];
    } else {
      vErrors.push(err40);
    }
    errors++;
  }
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
