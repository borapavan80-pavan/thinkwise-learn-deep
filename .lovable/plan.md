# ThinkWise AI — Implementation Plan

## Product goal

Create a usable AI study coach centered on the promise **“Learn by Thinking, Not Memorizing.”** Learners start a topic, explain what they already know, and receive layered, question-led explanations that build understanding rather than simply presenting an answer.

## Core experience

- Replace the placeholder home page with the authenticated learning workspace.
- Provide a left topic sidebar with saved conversations, a clear **New topic** action, and recent-topic navigation.
- Give every topic a dedicated `/learn/:threadId` URL so reloading or sharing an internal link restores the correct conversation.
- Use an inviting empty state with starter prompts such as “Why do seasons happen?”, “Explain compound interest intuitively,” and “How does recursion work?”
- Stream responses into the conversation with markdown support, optimistic user messages, a visible “Thinking…” state, stop/send controls, automatic scrolling, and reliable textarea focus.
- Coach responses will use analogies, progressive depth, short checks for understanding, and reflective follow-up questions; the system prompt will avoid rote-answer dumping.
- Surface useful errors for connectivity, rate limits, and exhausted AI credits without losing the learner’s draft.

## Accounts and persistence

- Enable Lovable Cloud for authentication, database persistence, and secure server-side functions.
- Add email/password and Google sign-in, plus logout and password-reset flows.
- Do not create a profile table; the account exists only for authentication and ownership.
- Store topic metadata and complete AI SDK message payloads in user-owned database tables.
- Apply row-level access rules so users can only read, create, rename, and delete their own topics and messages.
- Add explicit authenticated/service grants for every new public table.

## AI architecture

- Provision the managed Lovable AI key and keep it server-side.
- Use the AI SDK with the default fast chat model through Lovable AI.
- Add a streaming `/api/chat` server route that validates the signed-in user and verifies ownership of the requested topic before generating or saving content.
- Always pass the complete topic history to the model.
- Persist the user message and completed assistant message to the same topic, handling database errors explicitly.
- Build the visible chat surface from AI Elements primitives for conversation, messages, markdown responses, prompt input, and loading shimmer.

## Cognitive Lab design direction

- Use a restrained research-studio palette based on the selected colors: warm off-white `#F5F7F4`, near-black green `#17231F`, focused teal `#3D7A68`, and soft sage `#C6D7CE`, translated into semantic light/dark tokens.
- Pair **Manrope** for interface/body text with **Newsreader** for selective editorial headings and conceptual emphasis.
- Use a full-height, high-density learning workspace rather than a marketing landing page: narrow topic rail, generous reading column, and anchored composer.
- Create a distinctive ThinkWise mark inspired by branching thought paths / a concept map; use it in auth and empty states rather than a generic AI sparkle icon.
- Keep motion quiet and purposeful: sidebar selection transitions, subtle response reveal, and low-key loading shimmer; avoid gradients, floating decoration, and excessive cards.
- Ensure the layout collapses cleanly on mobile into a sheet-based topic navigator with a full-width conversation.

## Routes and metadata

- Public `/auth` and `/reset-password` routes.
- Protected `/learn/:threadId` workspace under the integration-managed authenticated layout.
- `/` redirects signed-in users to their latest/new topic and signed-out users to auth.
- Update title, description, Open Graph metadata, favicon/brand identity, and add a concise public `llms.txt` without exposing private learning routes.

## Validation

- Verify signup, login, Google entry point, password reset, logout cache cleanup, and protected-route redirects.
- Create two topics, send messages in each, switch between them, reload each dedicated URL, and confirm histories remain isolated and restored.
- Check streaming, markdown, focus behavior, delete/new-topic flows, and model/database error states.
- Validate desktop and mobile layouts, then run the project’s tests, lint, and production build checks.
