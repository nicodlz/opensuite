import * as React from "react";
import type { MailSearch, ThreadSummary } from "@opensuite/contracts";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "../shell/app-shell.tsx";
import { useMediaQuery } from "../shell/media.ts";
import { singlePaneQuery, useMailBack } from "./back-navigation.ts";
import { ComposeDock } from "./compose-dock.tsx";
import { conversationFocus, restingFocus, useFocusAfter } from "./focus.ts";
import { ListBody } from "./list-body.tsx";
import { ListToolbar } from "./list-toolbar.tsx";
import {
  ConfirmDelete,
  HelpButton,
  NewFolderDialog,
  ShortcutHelp,
} from "./mail-dialogs.tsx";
import { MailFab } from "./mail-fab.tsx";
import { MailReader } from "./mail-reader.tsx";
import { MailSearchBox, SearchChips, filterCount } from "./mail-search.tsx";
import { MailFolders } from "./mail-sidebar.tsx";
import { listSubtitle, sharedLabels, toggleRange } from "./list-summary.ts";
import { useDebounced, useListWidth, useMailTitle } from "./page-effects.ts";
import { PaneResizer } from "./pane-resizer.tsx";
import { useMailPrefs, type SwipeAction } from "./prefs.ts";
import { useDevicePrefs } from "./settings/model.ts";
import type { QuickAction } from "./thread-row.tsx";
import { useUndoOffer } from "./undo.ts";
import { useComposers } from "./use-composers.ts";
import { useCreateFolder } from "./use-create-folder.ts";
import { useMailActions } from "./use-mail-actions.ts";
import { useMailData } from "./use-mail-data.ts";
import { useMailKeys } from "./use-mail-keys.ts";
import { mailShortcuts } from "./mail-shortcuts.ts";

const noSelection: ReadonlySet<string> = new Set();
const initialParams = () => new URLSearchParams(window.location.search);

export function MailPage() {
  const prefs = useMailPrefs();
  const device = useDevicePrefs();
  const [selectedFolder, setFolder] = useState("");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 250);
  const [filters, setFilters] = useState<MailSearch>({});
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [selected, setSelected] = useState(() => initialParams().get("thread"));
  const [reading, setReading] = useState(() =>
    Boolean(initialParams().get("thread")),
  );
  const [notificationTarget] = useState(() => ({
    thread: initialParams().get("thread"),
    message: initialParams().get("message"),
  }));
  // Ticked rows belong to one view; a new folder, search, filter or sort
  // starts with nothing selected.
  const [selection, setSelection] = useState({ view: "", ids: noSelection });
  const lastChecked = useRef<string | null>(null);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  // Rows, and the heading of an empty list, follow the keyboard selection.
  const focusAfter = useFocusAfter("[data-thread-id], .list-title h1");
  const { notify, offer, undoLatest } = useUndoOffer();
  const coarse = useMediaQuery("(pointer: coarse)");
  const paneOff = prefs.readingPane === "off";
  const singlePane = useMediaQuery(singlePaneQuery) || paneOff;

  const searchInput: MailSearch = { ...filters, ...(query ? { query } : {}) };
  const data = useMailData({
    selectedFolder,
    search: searchInput,
    sort,
    selected,
    reading,
  });
  const { list, current, folder, boxes, isDrafts, threads, mailboxes } = data;
  const view = JSON.stringify([folder, searchInput, sort]);
  const checked = selection.view === view ? selection.ids : noSelection;
  const setChecked = (ids: ReadonlySet<string>) => setSelection({ view, ids });
  useListWidth(panesRef, prefs.listWidth);
  const onScreen = useRef({ folder, reading });
  useEffect(() => {
    onScreen.current = { folder, reading };
  });
  const leave = () => focusAfter(() => restingFocus(listRef.current));
  const actions = useMailActions({
    listKey: data.listKey,
    list,
    folder,
    current,
    selected,
    listRef,
    onScreen,
    setSelected,
    setReading,
    clearChecked: () => setChecked(new Set()),
    focusAfter,
    notify,
    offer,
  });
  const composers = useComposers({
    ownEmail: data.identity.data?.address.email,
    undoSeconds: prefs.undoSend,
    notify,
    offer,
    onLeave: leave,
  });

  function openThread(id: string) {
    setSelected(id);
    setReading(true);
    focusAfter(() => conversationFocus(listRef.current, id), { follow: true });
    if (list.find((item) => item.id === id)?.unread)
      actions.perform([id], { type: "read", value: true });
  }
  function step(direction: "next" | "previous") {
    const index = list.findIndex((thread) => thread.id === selected);
    const next =
      list[
        direction === "next"
          ? Math.min(index + 1, list.length - 1)
          : Math.max(index - 1, 0)
      ];
    if (!next) return;
    if (reading) openThread(next.id);
    else {
      setSelected(next.id);
      data.prefetch(next.id);
      // In the list, focus moves with the selection.
      conversationFocus(listRef.current, next.id)?.focus();
    }
  }
  function back() {
    setReading(false);
    focusAfter(() => restingFocus(listRef.current));
  }
  function selectFolder(id: string) {
    setFolder(id);
    setSelected(null);
    setReading(false);
    setChecked(new Set());
    scrollRef.current?.scrollTo({ top: 0 });
  }
  function toggleCheck(id: string, value: boolean, range: boolean) {
    setChecked(
      toggleRange(checked, list, lastChecked.current, id, value, range),
    );
    lastChecked.current = id;
  }
  const newFolder = useCreateFolder(selectFolder);
  const refresh = () => Promise.all([threads.refetch(), mailboxes.refetch()]);
  // Rows are memoized; their callbacks stay the same and call the latest.
  const handlers = { openThread, toggleCheck, ...actions, ...data };
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const [row] = useState(() => ({
    open: (id: string) => latest.current.openThread(id),
    check: (id: string, value: boolean, range: boolean) =>
      latest.current.toggleCheck(id, value, range),
    quick: (id: string, change: QuickAction) =>
      latest.current.quick(id, change),
    swipe: (id: string, action: SwipeAction) =>
      latest.current.swiped(id, action),
    prefetch: (id: string) => latest.current.prefetch(id),
  }));

  const selectedThread = list.find((thread) => thread.id === selected);
  const selectedLabels = selectedThread?.labels ?? [
    ...new Set(data.messages.flatMap((message) => message.labels)),
  ];
  const targets = checked.size ? [...checked] : selected ? [selected] : [];
  useMailBack({
    reading,
    drafting: composers.drafting,
    paneOff,
    onCloseDraft: () => {
      composers.minimizeAll();
      leave();
    },
    onCloseReader: back,
  });
  useMailKeys(help, () =>
    mailShortcuts({
      list,
      selected,
      selectedThread,
      reading,
      checked,
      targets,
      boxes,
      current,
      last: data.detail.data?.messages.at(-1),
      step,
      openThread,
      back,
      setChecked,
      toggleCheck,
      selectFolder,
      perform: actions.perform,
      request: actions.request,
      reply: composers.reply,
      compose: () => composers.compose(),
      undo: undoLatest,
      search: () => searchRef.current?.focus(),
      help: () => setHelp(true),
    }),
  );
  useMailTitle(current);

  const count = filterCount(filters);
  const searching = Boolean(query || count);
  const allChecked =
    list.length > 0 && list.every((thread) => checked.has(thread.id));
  const subtitle = listSubtitle({
    isDrafts,
    drafts: data.drafts.data?.drafts.length ?? 0,
    searching,
    results: list.length,
    more: threads.hasNextPage,
    folder: current,
  });
  const position = {
    index: list.findIndex((thread) => thread.id === selected),
    total: list.length,
  };
  const labelsFor = (thread: ThreadSummary) =>
    data.labels.filter(
      (label) => thread.labels.includes(label.id) && label.id !== folder,
    );
  const ownEmail = data.identity.data?.address.email ?? "";
  return (
    <AppShell
      product="mail"
      mainId="mail-main"
      mainClassName="mail-main"
      fab={false}
      primaryAction={{
        label: "Nouveau message",
        icon: "edit",
        shortcut: "C",
        onClick: () => composers.compose(),
      }}
      sidebar={
        <MailFolders
          loading={mailboxes.isPending}
          system={data.system}
          labels={data.labels}
          folder={folder}
          onSelect={selectFolder}
          onNewFolder={newFolder.start}
        />
      }
      search={
        <MailSearchBox
          value={search}
          filters={filters}
          inputRef={searchRef}
          listRef={listRef}
          onChange={setSearch}
          onFilters={setFilters}
          focusAfter={focusAfter}
        />
      }
      actions={<HelpButton onClick={() => setHelp(true)} />}
    >
      <div
        ref={panesRef}
        className={`mail-panes ${reading ? "show-reading" : ""} ${paneOff ? "pane-off" : ""} density-${device.density}`}
      >
        <section
          ref={listRef}
          className="thread-list"
          aria-label="Conversations"
        >
          <ListToolbar
            title={
              searching
                ? "Résultats de recherche"
                : (current?.name ?? "Messages")
            }
            subtitle={subtitle}
            count={list.length}
            checkedCount={checked.size}
            allChecked={allChecked}
            selectable={!isDrafts && list.length > 0}
            folder={current}
            mailboxes={boxes}
            checkedLabels={sharedLabels(checked, list)}
            refreshing={threads.isRefetching}
            sort={sort}
            onSort={setSort}
            onToggleAll={() =>
              setChecked(
                allChecked ? new Set() : new Set(list.map((t) => t.id)),
              )
            }
            onClear={() => setChecked(new Set())}
            onRefresh={() => void refresh()}
            onMarkAllRead={() =>
              actions.perform(
                list.filter((t) => t.unread).map((t) => t.id),
                { type: "read", value: true },
              )
            }
            onAction={(change) =>
              actions.request(
                [...checked],
                change.type === "trash" ? actions.trashChange() : change,
              )
            }
          />
          {searching && (
            <SearchChips filters={filters} onFilters={setFilters} />
          )}
          {threads.isFetching && threads.isPlaceholderData && (
            <div className="page-loading" aria-hidden="true" />
          )}
          <div className="thread-scroll" ref={scrollRef}>
            <ListBody
              isDrafts={isDrafts}
              drafts={data.drafts}
              onOpenDraft={({ id, ...content }) =>
                composers.compose(content, id)
              }
              threads={threads}
              mailboxes={mailboxes}
              searching={searching}
              folder={current}
              swipePrefs={prefs}
              onRefresh={refresh}
              items={{
                threads: list,
                selected,
                checked,
                labelsFor,
                scroller: scrollRef,
                ownEmail,
                selecting: coarse && checked.size > 0,
                onOpen: row.open,
                onCheck: row.check,
                onPrefetch: row.prefetch,
                onQuick: row.quick,
                onSwipe: row.swipe,
              }}
            />
          </div>
        </section>
        {!singlePane && (
          <PaneResizer panes={panesRef} width={prefs.listWidth} />
        )}
        <MailReader
          paneRef={paneRef}
          panesRef={panesRef}
          singlePane={singlePane}
          reading={reading}
          selected={selected}
          folder={current}
          mailboxes={boxes}
          labels={selectedLabels}
          starred={
            selectedThread?.starred ??
            data.messages.some((message) => message.starred)
          }
          position={position}
          detail={data.detail}
          focusMessageId={
            selected === notificationTarget.thread
              ? notificationTarget.message
              : null
          }
          aliasesByMessage={data.aliasesByMessage}
          checkedCount={checked.size}
          onBack={back}
          onAction={(change) => {
            if (selected) actions.request([selected], change);
          }}
          onStep={step}
          onReply={composers.reply}
        />
      </div>
      <MailFab scroller={scrollRef} onCompose={() => composers.compose()} />
      <ComposeDock
        composers={composers}
        from={data.identity.data?.address.email}
        aliases={data.aliasList.data ?? []}
        addresses={data.mailboxAddresses.data?.addresses ?? []}
        onLeave={leave}
        onNotice={(message) => notify({ message })}
      />
      <ConfirmDelete
        threadIds={actions.confirmDelete}
        onCancel={() => actions.setConfirmDelete(null)}
        onConfirm={(ids) => actions.perform(ids, { type: "delete" })}
      />
      {newFolder.open && (
        <NewFolderDialog
          open
          pending={newFolder.pending}
          error={newFolder.error}
          onClose={newFolder.close}
          onCreate={newFolder.submit}
        />
      )}
      <ShortcutHelp open={help} onOpenChange={setHelp} />
    </AppShell>
  );
}
