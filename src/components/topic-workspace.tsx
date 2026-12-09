import { ErrorBoundary } from "@/components/error-boundary";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SpeechProvider, useSpeech } from "@/hooks/use-speech";
import { supabase } from "@/integrations/supabase/client";
import {
  createTopic,
  deleteTopic,
  getTopicBySlug,
  listTopics,
  renameTopic,
} from "@/lib/topics.functions";
import { useChat } from "@ai-sdk/react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  BookOpen,
  BrainCircuit,
  BriefcaseBusiness,
  FileText,
  ImageIcon,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

type Topic = { id: string; slug: string; title: string; updated_at: string };
const starters = [
  "Why do seasons happen?",
  "Explain compound interest intuitively",
  "How does recursion work?",
];
const learningCompletePattern = /<learning-complete>([\s\S]*?)<\/learning-complete>/i;
const imageRequestPattern =
  /\b(generate|create|draw|make|design|render|illustrate|sketch|paint|show me|give me)\b[^.?!]{0,60}\b(image|images|picture|pictures|photo|photos|drawing|illustration|artwork|poster|logo|wallpaper|painting|sketch|diagram picture|visual)\b/i;

function isImageRequest(text: string) {
  return imageRequestPattern.test(text);
}

function getParts(message: UIMessage): any[] {
  return Array.isArray(message?.parts) ? (message.parts as any[]) : [];
}

function getMessageText(message: UIMessage) {
  return getParts(message)
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
}

// Guards against duplicate React keys (and dropped nodes) when optimistic,
// streamed, and server-persisted messages overlap.
function dedupeById(list: UIMessage[]): UIMessage[] {
  const seen = new Set<string>();
  return (Array.isArray(list) ? list : []).filter((message) => {
    const id = message?.id;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function MeadowBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;

      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);

      const styles = getComputedStyle(document.documentElement);
      const meadow = styles.getPropertyValue("--muted").trim();
      const leaf = styles.getPropertyValue("--accent").trim();
      const deep = styles.getPropertyValue("--primary").trim();

      const paintHill = (
        color: string,
        opacity: number,
        start: number,
        first: [number, number],
        second: [number, number],
        end: [number, number],
      ) => {
        context.beginPath();
        context.moveTo(0, height * start);
        context.bezierCurveTo(
          width * first[0],
          height * first[1],
          width * second[0],
          height * second[1],
          width * end[0],
          height * end[1],
        );
        context.lineTo(width, height);
        context.lineTo(0, height);
        context.closePath();
        context.globalAlpha = opacity;
        context.fillStyle = color;
        context.fill();
      };

      paintHill(meadow, 0.42, 0.72, [0.2, 0.59], [0.42, 0.79], [1, 0.61]);
      paintHill(leaf, 0.32, 0.83, [0.2, 0.72], [0.56, 0.91], [1, 0.74]);
      paintHill(deep, 0.2, 0.92, [0.22, 0.82], [0.72, 0.98], [1, 0.84]);
      context.globalAlpha = 1;
    };

    draw();
    const resizeObserver = new ResizeObserver(draw);
    resizeObserver.observe(canvas);
    const themeObserver = new MutationObserver(draw);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      resizeObserver.disconnect();
      themeObserver.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
    />
  );
}

export function TopicWorkspace({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listTopics);
  const getFn = useServerFn(getTopicBySlug);
  const createFn = useServerFn(createTopic);
  const deleteFn = useServerFn(deleteTopic);
  const renameFn = useServerFn(renameTopic);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topic, setTopic] = useState({ id: "", slug, title: "New topic" });
  const topicId = topic.id;
  const [initialMessages, setInitialMessages] = useState<UIMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setInitialMessages([]);
    Promise.all([listFn(), getFn({ data: { slug } })])
      .then(([topicList, detail]) => {
        if (!active) return;
        setTopics(topicList);
        if (!detail.topic) {
          // Slug no longer exists (deleted or renamed) — recover instead of crashing.
          const fallback = topicList[0];
          if (fallback) {
            navigate({ to: "/learn/$slug", params: { slug: fallback.slug }, replace: true });
          } else {
            createFn({ data: { title: "New topic" } })
              .then((created) =>
                navigate({ to: "/learn/$slug", params: { slug: created.slug }, replace: true }),
              )
              .catch(() => {
                if (active) {
                  setError("Could not open this topic.");
                  setLoading(false);
                }
              });
          }
          return;
        }
        setTopic(detail.topic);
        setInitialMessages(detail.messages as unknown as UIMessage[]);
        setLoading(false);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load your study space.");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [slug, listFn, getFn, loadAttempt]);

  async function newTopic() {
    const created = await createFn({ data: { title: "New topic" } });
    setMobileOpen(false);
    navigate({ to: "/learn/$slug", params: { slug: created.slug } });
  }
  async function removeTopic(id: string) {
    const item = topics.find((candidate) => candidate.id === id);
    if (!window.confirm(`Delete “${item?.title ?? "this topic"}” and its conversation?`)) return;
    await deleteFn({ data: { topicId: id } });
    const remaining = topics.filter((item) => item.id !== id);
    if (id === topicId) {
      if (remaining[0])
        navigate({ to: "/learn/$slug", params: { slug: remaining[0].slug } });
      else await newTopic();
    } else setTopics(remaining);
  }
  async function editTopic(id: string, currentTitle: string) {
    const title = window.prompt("Rename this topic", currentTitle);
    if (!title?.trim() || title.trim() === currentTitle) return;
    const cleanTitle = title.trim();
    const updated = await renameFn({ data: { topicId: id, title: cleanTitle } });
    setTopics(
      topics.map((item) =>
        item.id === id ? { ...item, title: updated.title, slug: updated.slug } : item,
      ),
    );
    if (id === topicId) {
      setTopic({ id, slug: updated.slug, title: updated.title });
      if (updated.slug !== slug)
        navigate({ to: "/learn/$slug", params: { slug: updated.slug }, replace: true });
    }
  }
  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }


  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex items-center gap-3 border-b border-sidebar-border px-5 py-5">
        <ThinkWiseMark />
        <div>
          <p className="font-semibold leading-none">ThinkWise</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Cognitive Lab
          </p>
        </div>
      </div>
      <div className="p-4">
        <Button className="h-10 w-full justify-start shadow-none" onClick={newTopic}>
          <Plus /> New topic
        </Button>
      </div>
      <div className="flex items-center justify-between px-5 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        <span>Recent topics</span>
        <span>{topics.length}</span>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {topics.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs leading-5 text-muted-foreground">
            Start a new topic to begin learning.
          </p>
        ) : (
          topics.map((item) => (
            <div
              key={item.id}
              className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-md transition-colors ${item.id === topicId ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
            >
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-start px-3 py-2.5 font-normal"
                onClick={() => {
                  setMobileOpen(false);
                  navigate({ to: "/learn/$slug", params: { slug: item.slug } });
                }}
              >
                <BookOpen className="shrink-0" />
                <span className="truncate">{item.title}</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="mr-1 opacity-70 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                    aria-label={`Manage ${item.title}`}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => editTopic(item.id, item.title)}>
                    <Pencil /> Rename topic
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => removeTopic(item.id)}
                  >
                    <Trash2 /> Delete topic
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))
        )}
      </nav>
      <div className="border-t border-sidebar-border p-3">
        <Button variant="ghost" className="w-full justify-start" asChild>
          <a href="/quiz">
            <BrainCircuit /> Quiz mode
          </a>
        </Button>
        <Button variant="ghost" className="w-full justify-start" asChild>
          <a href="/dashboard">
            <LayoutDashboard /> Learning dashboard
          </a>
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start text-muted-foreground"
          onClick={signOut}
        >
          <LogOut /> Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <main className="relative isolate flex h-dvh overflow-hidden bg-background">
      <MeadowBackdrop />
      <aside className="relative z-10 hidden w-72 shrink-0 border-r border-sidebar-border md:block">
        {sidebar}
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="fixed left-3 top-3 z-40 md:hidden"
            aria-label="Open topics"
          >
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Topics</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>
      <section className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b px-5 pl-16 md:px-8">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{topic.title}</p>
            <p className="text-xs text-muted-foreground">Think it through, one step at a time</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Manage current topic">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => editTopic(topicId, topic.title)}>
                <Pencil /> Rename topic
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => removeTopic(topicId)}
              >
                <Trash2 /> Delete topic
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        {loading ? (
          <div className="grid flex-1 place-items-center" role="status" aria-live="polite">
            <Shimmer>Loading conversation history…</Shimmer>
          </div>
        ) : error ? (
          <div className="grid flex-1 place-items-center p-6 text-center">
            <div>
              <p className="font-serif text-2xl">This topic couldn’t open.</p>
              <p className="mt-2 text-sm text-muted-foreground">{error}</p>
              <Button
                className="mt-5"
                variant="outline"
                onClick={() => setLoadAttempt((value) => value + 1)}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <SpeechProvider>
            <Chat
              key={topicId}
              topicId={topicId}
              initialMessages={initialMessages}
              onComplete={async () => {
                const updated = await listFn();
                setTopics(updated);
                const current = updated.find((item) => item.id === topicId);
                if (current) {
                  setTopic({ id: current.id, slug: current.slug, title: current.title });
                  if (current.slug !== slug)
                    navigate({
                      to: "/learn/$slug",
                      params: { slug: current.slug },
                      replace: true,
                    });
                }
              }}
            />
          </SpeechProvider>
        )}
      </section>
    </main>
  );
}

function Chat({
  topicId,
  initialMessages,
  onComplete,
}: {
  topicId: string;
  initialMessages: UIMessage[];
  onComplete: () => void;
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [imagePending, setImagePending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastRequestRef = useRef<{ text: string; files?: File[] } | null>(null);
  const retryCountRef = useRef(0);
  const inFlightRef = useRef(false);
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { id: topicId },
        fetch: async (input, init) => {
          const { data } = await supabase.auth.getSession();
          const headers = new Headers(init?.headers);
          if (data.session) headers.set("Authorization", `Bearer ${data.session.access_token}`);
          // Network timeout: abort if no response within 45s
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 45000);
          const externalSignal = init?.signal;
          if (externalSignal) {
            if (externalSignal.aborted) controller.abort();
            else externalSignal.addEventListener("abort", () => controller.abort());
          }
          try {
            return await fetch(input, { ...init, headers, signal: controller.signal });
          } finally {
            clearTimeout(timeout);
          }
        },
      }),
    [topicId],
  );
  function friendlyError(message: string) {
    if (message.includes("could not be saved") || message.includes("Could not save"))
      return "This message wasn’t saved. Please retry before leaving or refreshing this topic.";
    if (message.includes("402"))
      return "AI credits are exhausted. Add credits in workspace billing to continue.";
    if (message.includes("429"))
      return "ThinkWise is receiving many requests. Please try again shortly.";
    if (message.toLowerCase().includes("abort") || message.toLowerCase().includes("timeout"))
      return "The connection timed out. Check your internet and try again.";
    if (message.toLowerCase().includes("network") || message.toLowerCase().includes("fetch"))
      return "Network error. Check your connection and try again.";
    return "The response was interrupted. Your question is saved—press Retry to continue.";
  }
  const { messages, sendMessage, setMessages, status, stop } = useChat({
    id: topicId,
    messages: initialMessages,
    transport,
    onError: (cause) => {
      inFlightRef.current = false;
      // Auto-retry once on transient failures (skip credit/rate-limit errors)
      const msg = cause.message || "";
      const isTransient = !msg.includes("402") && !msg.includes("429");
      if (isTransient && retryCountRef.current < 1 && lastRequestRef.current) {
        retryCountRef.current += 1;
        const req = lastRequestRef.current;
        setError("Reconnecting…");
        setTimeout(() => {
          void performSend(req.text, req.files, true);
        }, 800);
        return;
      }
      setError(friendlyError(msg));
    },
    onFinish: () => {
      inFlightRef.current = false;
      retryCountRef.current = 0;
      lastRequestRef.current = null;
      onComplete();
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
  });
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);
  async function performSend(text: string, files: File[] | undefined, isRetry: boolean) {
    if (inFlightRef.current && !isRetry) return;
    inFlightRef.current = true;
    if (!isRetry) {
      retryCountRef.current = 0;
      lastRequestRef.current = { text, files };
    }
    setError("");
    let fileList: FileList | undefined;
    if (files && files.length > 0) {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      fileList = dt.files;
    }
    try {
      await sendMessage({
        text: text || "Please review the attached file(s) and begin a Socratic learning session.",
        files: fileList,
      });
    } catch {
      // onError handles user-facing state
    }
    requestAnimationFrame(() => textareaRef.current?.focus());
  }
  async function generateImage(prompt: string) {
    if (imagePending || status === "submitted" || status === "streaming") return;
    setError("");
    setImagePending(true);
    const optimisticId = `local-${Date.now()}`;
    setMessages((current) => [
      ...current,
      { id: optimisticId, role: "user", parts: [{ type: "text", text: prompt }] } as UIMessage,
    ]);
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/generate-image", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
        },
        body: JSON.stringify({ topicId, prompt }),
      });
      const payload = (await response.json().catch(() => null)) as {
        userMessage?: UIMessage;
        assistantMessage?: UIMessage;
        error?: string;
      } | null;
      const isRenderable = (m?: UIMessage) =>
        !!m && typeof m.id === "string" && Array.isArray(m.parts);
      if (!response.ok || !isRenderable(payload?.assistantMessage)) {
        throw new Error(payload?.error || "Image generation isn’t available right now.");
      }
      setMessages((current) =>
        dedupeById([
          ...current.filter((message) => message.id !== optimisticId),
          ...(isRenderable(payload?.userMessage) ? [payload!.userMessage as UIMessage] : []),
          payload!.assistantMessage as UIMessage,
        ]),
      );
      onComplete();
    } catch (cause) {
      console.error("Image generation failed", cause);
      setMessages((current) => current.filter((message) => message.id !== optimisticId));
      setInput(prompt);
      setError(cause instanceof Error ? cause.message : "Image generation failed. Please retry.");
    } finally {
      setImagePending(false);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }
  async function submitText(text: string, files?: File[]) {
    const clean = text.trim();
    const hasFiles = !!files && files.length > 0;
    if ((!clean && !hasFiles) || status === "submitted" || status === "streaming" || imagePending)
      return;
    setInput("");
    if (!hasFiles && isImageRequest(clean)) {
      await generateImage(clean);
      return;
    }
    await performSend(clean, hasFiles ? files : undefined, false);
  }
  function retryLast() {
    const req = lastRequestRef.current;
    if (!req || status === "submitted" || status === "streaming") return;
    retryCountRef.current = 0;
    void performSend(req.text, req.files, true);
  }
  return (
    <>
      <Conversation className="mx-auto w-full max-w-4xl">
        <ConversationContent className="mx-auto w-full max-w-3xl gap-7 px-5 pb-36 pt-10 md:px-8">
          <ErrorBoundary
            label="chat-messages"
            fallback={(reset) => (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
                <p className="font-medium text-foreground">
                  This conversation couldn’t be displayed.
                </p>
                <p className="mt-1 text-muted-foreground">
                  Your messages are saved. Reload the transcript to continue.
                </p>
                <Button type="button" size="sm" className="mt-3" onClick={reset}>
                  Reload conversation
                </Button>
              </div>
            )}
          >
          {messages.length === 0 ? (
            <div className="flex min-h-[55vh] flex-col justify-center">
              <div className="mb-7 flex items-center gap-3">
                <div className="h-px w-8 bg-primary" />
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                  Begin with curiosity
                </span>
              </div>
              <h1 className="max-w-2xl font-serif text-4xl leading-tight tracking-tight md:text-6xl">
                What would you like to{" "}
                <em className="font-normal text-primary">truly understand?</em>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">
                Tell me the idea—and what you already think it means. We’ll build understanding from
                there.
              </p>
              <div className="mt-8 grid gap-2 sm:grid-cols-3">
                {starters.map((starter) => (
                  <Button
                    key={starter}
                    variant="outline"
                    className="h-auto justify-start whitespace-normal px-4 py-3 text-left font-normal"
                    onClick={() => submitText(starter)}
                  >
                    {starter}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            dedupeById(messages).map((message) => {
              const parts = getParts(message);
              const text = getMessageText(message);
              const application = text.match(learningCompletePattern)?.[1]?.trim();
              const visibleText = text.replace(learningCompletePattern, "").trim();
              const fileParts = parts.filter(
                (part: any) =>
                  part?.type === "file" &&
                  typeof part.mediaType === "string" &&
                  typeof part.url === "string",
              ) as Array<{ type: "file"; mediaType: string; url: string; filename?: string }>;
              const imageParts = fileParts.filter((p) => p.mediaType.startsWith("image/"));
              const pdfParts = fileParts.filter((p) => p.mediaType === "application/pdf");
              const generatedImages = parts
                .filter(
                  (part: any) =>
                    part?.type === "tool-generate_image" &&
                    part.state === "output-available" &&
                    part.output &&
                    typeof part.output.image === "string",
                )
                .map((part: any) => ({
                  url: part.output.image as string,
                  prompt: (part.output.prompt as string | undefined) ?? "Generated image",
                }));
              const generatingImage = parts.some(
                (part: any) =>
                  part?.type === "tool-generate_image" &&
                  (part.state === "input-streaming" ||
                    part.state === "input-available" ||
                    part.state === "call"),
              );
              const imageToolError = parts
                .map((part: any) =>
                  part?.type === "tool-generate_image" &&
                  part.state === "output-available" &&
                  part.output &&
                  typeof part.output.error === "string"
                    ? (part.output.error as string)
                    : null,
                )
                .find((v): v is string => !!v);
              return (
                <Message key={message.id} from={message.role}>
                  <MessageContent
                    className={
                      message.role === "assistant"
                        ? "w-full text-[15px] leading-7"
                        : "bg-primary text-primary-foreground"
                    }
                  >
                    {imageParts.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {imageParts.map((part, i) => (
                          <a
                            key={i}
                            href={part.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block overflow-hidden rounded-lg border border-border bg-background"
                          >
                            <img
                              src={part.url}
                              alt={part.filename ?? "User-provided study material"}
                              className="max-h-64 max-w-[16rem] object-contain sm:max-w-xs"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                    {pdfParts.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {pdfParts.map((part, i) => (
                          <a
                            key={i}
                            href={part.url}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-2 rounded-lg border border-border bg-background/80 px-3 py-2 text-sm text-foreground hover:bg-accent"
                          >
                            <FileText className="size-4 shrink-0 text-primary" />
                            <span className="max-w-[14rem] truncate">
                              {part.filename ?? "Document.pdf"}
                            </span>
                          </a>
                        ))}
                      </div>
                    )}
                    {generatingImage && generatedImages.length === 0 && !imageToolError && (
                      <div className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
                        <ImageIcon className="size-4 shrink-0 text-primary" />
                        <Shimmer>Generating image…</Shimmer>
                      </div>
                    )}
                    {generatedImages.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {generatedImages.map((img, i) => (
                          <a
                            key={i}
                            href={img.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block overflow-hidden rounded-lg border border-border bg-background"
                          >
                            <img
                              src={img.url}
                              alt={img.prompt}
                              className="max-h-96 max-w-md object-contain"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                    {imageToolError && (
                      <p className="mb-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        {imageToolError}
                      </p>
                    )}
                    {visibleText && (
                      <AssistantBody
                        id={message.id}
                        role={message.role}
                        text={visibleText}
                      />
                    )}
                  </MessageContent>
                  {message.role === "assistant" && (
                    <div className="flex w-full flex-wrap items-center gap-1">
                      <MessageSpeaker id={message.id} text={visibleText} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-xs text-muted-foreground"
                        disabled={status === "submitted" || status === "streaming"}
                        onClick={() =>
                          submitText(
                            "I’d like a small hint for the current question. Please give one concise hint without revealing the answer.",
                          )
                        }
                      >
                        <Lightbulb /> Hint
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-xs text-muted-foreground"
                        disabled={status === "submitted" || status === "streaming"}
                        onClick={() =>
                          submitText(
                            "Please create a short quiz (3–5 questions) based on the material we’ve covered so far in this conversation, including any uploaded PDFs or images. Ask one question at a time, wait for my answer, then give brief feedback before the next question.",
                          )
                        }
                      >
                        <FileText /> Quiz me
                      </Button>
                      {application && (
                        <aside
                          className="mt-3 w-full rounded-xl border border-primary/20 bg-accent/35 p-4"
                          aria-label="Real-life application"
                        >
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-primary">
                            <BriefcaseBusiness className="size-4" /> Real-life application
                          </div>
                          <p className="mt-2 text-sm leading-6 text-foreground">{application}</p>
                        </aside>
                      )}
                    </div>
                  )}
                </Message>
              );
            })
          )}
          {imagePending && (
            <Message from="assistant">
              <MessageContent>
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
                  <ImageIcon className="size-4 shrink-0 text-primary" />
                  <Shimmer>Creating your image…</Shimmer>
                </div>
              </MessageContent>
            </Message>
          )}
          {status === "submitted" && (
            <Message from="assistant">
              <MessageContent>
                <Shimmer>Thinking through this with you…</Shimmer>
              </MessageContent>
            </Message>
          )}
          </ErrorBoundary>
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-background via-background to-transparent px-4 pb-5 pt-12 md:left-72">
        <div className="pointer-events-auto mx-auto max-w-3xl">
          {error && (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span className="min-w-0 flex-1">{error}</span>
              {lastRequestRef.current && status !== "submitted" && status !== "streaming" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 border-destructive/30 text-destructive hover:bg-destructive/10"
                  onClick={retryLast}
                >
                  Retry
                </Button>
              )}
            </div>
          )}
          <Composer
            input={input}
            setInput={setInput}
            textareaRef={textareaRef}
            status={imagePending ? "submitted" : status}
            stop={stop}
            onSubmit={submitText}
          />
        </div>
      </div>
    </>
  );
}

type Attachment = {
  id: string;
  file: File;
  kind: "image" | "pdf" | "file";
  previewUrl?: string;
};

function Composer({
  input,
  setInput,
  textareaRef,
  status,
  stop,
  onSubmit,
}: {
  input: string;
  setInput: (value: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  status: string;
  stop: () => void;
  onSubmit: (text: string, files?: File[]) => Promise<void>;
}) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      attachments.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    };
  }, [attachments]);

  function addFiles(list: FileList | null, kind: Attachment["kind"]) {
    if (!list) return;
    const next: Attachment[] = Array.from(list).map((file) => ({
      id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      kind,
      previewUrl: kind === "image" ? URL.createObjectURL(file) : undefined,
    }));
    setAttachments((prev) => [...prev, ...next]);
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  }

  function toggleVoice() {
    setVoiceError("");
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError("Voice input isn’t supported in this browser.");
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      return;
    }
    const recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";
    let baseline = input;
    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setInput((baseline ? baseline + " " : "") + transcript);
    };
    recognition.onerror = (event: any) => {
      setVoiceError(`Voice input error: ${event.error ?? "unknown"}`);
      setRecording(false);
    };
    recognition.onend = () => setRecording(false);
    recognitionRef.current = recognition;
    baseline = input;
    recognition.start();
    setRecording(true);
  }

  async function handleSubmit(text: string) {
    const composed = text.trim();
    const sendable = attachments.filter(
      (a) => a.kind === "image" || a.file.type === "application/pdf",
    );
    const unsupported = attachments.filter(
      (a) => a.kind !== "image" && a.file.type !== "application/pdf",
    );
    let finalText = composed;
    if (unsupported.length > 0) {
      const summary = unsupported.map((a) => `• ${a.file.name}`).join("\n");
      finalText = finalText
        ? `${finalText}\n\nReferenced files (not directly readable):\n${summary}`
        : `I’ve referenced these files:\n${summary}`;
    }
    if (!finalText && sendable.length === 0 && unsupported.length === 0) return;
    const files = sendable.map((a) => a.file);
    await onSubmit(finalText, files.length > 0 ? files : undefined);
    attachments.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    setAttachments([]);
  }

  const sending = status === "submitted" || status === "streaming";
  const canSend = (input.trim().length > 0 || attachments.length > 0) && !sending;

  return (
    <>
      {voiceError && (
        <p className="mb-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {voiceError}
        </p>
      )}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        multiple
        className="hidden"
        onChange={(e) => {
          const allowed = ["image/jpeg", "image/png", "image/webp"];
          const files = Array.from(e.target.files ?? []).filter((f) => allowed.includes(f.type));
          if (e.target.files && files.length !== e.target.files.length) {
            setVoiceError("Only JPG, PNG, and WEBP images are supported.");
          }
          const dt = new DataTransfer();
          files.forEach((f) => dt.items.add(f));
          addFiles(dt.files, "image");
          e.target.value = "";
        }}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files, "pdf");
          e.target.value = "";
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files, "file");
          e.target.value = "";
        }}
      />
      <PromptInput
        onSubmit={({ text }) => handleSubmit(text)}
        className="rounded-xl bg-background shadow-[0_12px_40px_-18px_var(--shadow-color)] [--shadow-color:var(--primary)]"
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {attachments.map((a) => (
              <div
                key={a.id}
                className="group relative flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-1.5 pr-7"
              >
                {a.kind === "image" && a.previewUrl ? (
                  <img
                    src={a.previewUrl}
                    alt={a.file.name}
                    className="h-12 w-12 rounded-md object-cover"
                  />
                ) : (
                  <div className="grid h-12 w-12 place-items-center rounded-md bg-background">
                    {a.kind === "pdf" ? (
                      <FileText className="size-5 text-primary" />
                    ) : (
                      <Paperclip className="size-5 text-muted-foreground" />
                    )}
                  </div>
                )}
                <div className="min-w-0 max-w-[160px] pr-1">
                  <p className="truncate text-xs font-medium">{a.file.name}</p>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {a.kind === "pdf"
                      ? "PDF document"
                      : a.kind === "image"
                        ? "Image"
                        : "File"}{" "}
                    · {(a.file.size / 1024).toFixed(0)} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeAttachment(a.id)}
                  aria-label={`Remove ${a.file.name}`}
                  className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <PromptInputTextarea
          ref={textareaRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask about a concept, or tell me what you think so far…"
          className="min-h-20 px-4"
        />
        <PromptInputFooter className="justify-between gap-2">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Add attachment"
                >
                  <Plus />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top">
                <DropdownMenuItem onSelect={() => imageInputRef.current?.click()}>
                  <ImageIcon /> Upload Image
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pdfInputRef.current?.click()}>
                  <FileText /> Upload PDF
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                  <Upload /> Upload File
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              variant={recording ? "default" : "ghost"}
              size="icon-sm"
              aria-label={recording ? "Stop voice input" : "Start voice input"}
              aria-pressed={recording}
              onClick={toggleVoice}
              className={recording ? "animate-pulse" : ""}
            >
              {recording ? <Square /> : <Mic />}
            </Button>
            <span className="hidden px-1 text-[11px] text-muted-foreground sm:inline">
              Enter to send · Shift + Enter for new line
            </span>
          </div>
          <PromptInputSubmit
            status={status as any}
            onStop={stop}
            disabled={!canSend && status !== "streaming"}
          />
        </PromptInputFooter>
      </PromptInput>
    </>
  );
}

function AssistantBody({ id, role, text }: { id: string; role: string; text: string }) {
  const { activeId, state } = useSpeech();
  const isSpeaking = role === "assistant" && activeId === id && state !== "idle";
  return (
    <div
      className={
        isSpeaking
          ? "rounded-md bg-primary/10 ring-1 ring-primary/30 transition-colors px-2 -mx-2 py-1 -my-1"
          : "transition-colors"
      }
    >
      <MessageResponse>{text}</MessageResponse>
    </div>
  );
}

function MessageSpeaker({ id, text }: { id: string; text: string }) {
  const { activeId, state, supported, speak, pause, resume, stop } = useSpeech();
  if (!supported || !text.trim()) return null;
  const isActive = activeId === id;
  const speaking = isActive && state === "speaking";
  const paused = isActive && state === "paused";

  return (
    <div className="flex items-center gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 px-2 text-xs text-muted-foreground"
        aria-label={speaking ? "Pause reading" : paused ? "Resume reading" : "Read aloud"}
        aria-pressed={isActive}
        onClick={() => {
          if (speaking) pause();
          else if (paused) resume();
          else speak(id, text);
        }}
      >
        {speaking ? <Pause /> : paused ? <Play /> : <Volume2 />}
        {speaking ? "Pause" : paused ? "Resume" : "Listen"}
      </Button>
      {isActive && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-xs text-muted-foreground"
          aria-label="Stop reading"
          onClick={stop}
        >
          <VolumeX />
          Stop
        </Button>
      )}
    </div>
  );
}
