---
name: tdd
description: Write the test first, through the public interface. Use when you build a feature or fix a bug, and when you decide where a test goes, what it checks, or whether an edge case needs one.
---

# Test first

Work in small rounds: a failing test, the least code that passes it, then tidy up. Each test goes through a seam and has one line that says which behaviour it guards. A test without such a reason is not written.

## Seams

A seam is a place where behaviour can be seen without reaching inside.

- The public interface of a module: its exports, its command line, its HTTP routes.
- The events of a state machine: send an event to a state, then check the next state and its outputs.

## Before you start

1. Look at the tests beside the code. Their runner, names, place and style win over everything here.
2. Find the command that runs one test file.
3. Choose the lightest environment that the seam needs. A pure function gets no database, network or browser.

## One round for each behaviour

1. **Red.** Write one test through a seam. Run it and see it fail for the expected reason: the assertion, not a typo or an import.
2. **Green.** Write the least code that passes it. Run the file again.
3. **Tidy.** Clean up only the code of this round. The tests stay as they are. If a tidy-up breaks a test, that test looked inside: write it again through the seam.

Run one command at a time. Typecheck only if you changed types. At the end, run the commands the ticket names.

## Edge cases

Write a test for an edge case only if the case is real and its input can reach the seam. Otherwise let the code fail clearly, without a test. More than about three edge cases at one seam mean that the design leaks: look for the type or state that removes them.

## A good test

- It survives each refactoring that keeps the behaviour.
- Its expected value is a literal or a worked example, never computed the way the code does it.
- It overlaps with no other test.
- It is typed like the rest of the code.

## Avoid

- Mocks of your own modules, tests of private functions, counts of internal calls. Replace only what is outside: the network, the clock, another service.
- A stand-in that does something the real thing never would.
- All tests first and then all code.
- Changing a test only to make it pass.

## Done

- Each new test was seen failing for the expected reason, and says which behaviour it guards.
- The tests for the files you touched and the checks the ticket names pass.
