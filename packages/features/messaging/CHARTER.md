---
kind: feature
name: messaging
purpose: Own staged publications, mailbox deliveries and their resolution history.
owner: core
entries: []
tables:
  owns: [messages, staged_messages, deliveries, resolutions, asks, spawn_intents]
---

# Messaging

Messaging owns mailbox custody across attempts and logical turns.

## Boundary

The session checkpoint alone may also update staged requests and deliveries and publish messages.
Ask and spawn tables are reserved in the registry. Storage refuses those requests.

## Interface

The database exposes binding and staging through its scoped repositories. Its mailbox scan returns the deliveries of abandoned turns, because the session may only abandon the turn itself. This feature exports no activities yet.

## State

An immutable batch records the objective and ordered membership even for an objective without messages.
