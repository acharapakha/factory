-- One project with its owner, its control service and items whose checked change waits in the ship stage. One was cancelled there.
\set project '''5a000000-0000-4000-8000-000000000001'''
insert into public.projects values (:project, 1, 2, 1);
insert into public.principals select sha256(convert_to(who, 'UTF8')), 1, 1 from (values
  ('{"actorId":"ship-owner","instanceId":"local","kind":"human"}'),
  ('{"actorId":"control","instanceId":"local","kind":"service"}')) as t(who);
insert into public.project_grants values
  (sha256('{"actorId":"ship-owner","instanceId":"local","kind":"human"}'), :project, 1, 1, 1),
  (sha256('{"actorId":"control","instanceId":"local","kind":"service"}'), :project, 2, 1, 1);
insert into public.items_projection
  select :project, item, 'task', case item when 'stopped' then 'cancelled' else 'running' end, 0, '{"variant":"stable"}', 'manifest',
    '[{"stageId":"ship","traversalId":"pass"}]', 1, 'origin'
  from unnest(array['shipped', 'withdrawn', 'too-late', 'merged-late', 'never-merged', 'unsent-push', 'unsent-pr', 'unsent-merge', 'landed', 'push-landed', 'revoked', 'asked-again', 'joined', 'joined-late', 'stopped']) as item;
insert into public.change_summaries
  select :project, item, repeat('1', 40), sha256('summary'), jsonb_build_object(
    'repository', 'repo', 'baseRevision', repeat('2', 40), 'headRevision', repeat('1', 40), 'truncated', false,
    'commitCount', 1, 'diffRef', 'diff', 'diffDigest', 'sha256:' || encode(sha256('diff'), 'hex'),
    'files', '[{"path":"src/a.ts","status":"modified","additions":1,"deletions":1,"binary":false}]'::jsonb,
    'labels', '{"untrusted":true,"sensitive":false,"uSources":["text"],"sSources":[]}'::jsonb)
  from unnest(array['shipped', 'withdrawn', 'too-late', 'merged-late', 'never-merged', 'unsent-push', 'unsent-pr', 'unsent-merge', 'landed', 'push-landed', 'revoked', 'asked-again', 'joined', 'joined-late']) as item;
