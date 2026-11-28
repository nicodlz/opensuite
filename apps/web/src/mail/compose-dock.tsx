import * as React from "react";
import type { Alias } from "../aliases/client.ts";
import { canSendFrom } from "../aliases/model.ts";
import { Composer } from "./composer.tsx";
import type { Composers } from "./use-composers.ts";

/** The open composer windows, docked at the bottom right. */
export function ComposeDock({
  composers,
  from,
  aliases,
  addresses,
  onLeave,
  onNotice,
}: {
  composers: Composers;
  from: string | undefined;
  aliases: Alias[];
  addresses: {
    id: string;
    address: string;
    primary: boolean;
    ready: boolean;
  }[];
  onLeave: () => void;
  onNotice: (message: string) => void;
}) {
  const senders = [
    ...aliases.filter(canSendFrom),
    ...addresses.filter((item) => !item.primary && item.ready),
  ];
  return (
    <div className="compose-dock">
      {composers.composers.map((state) => (
        <Composer
          key={state.key}
          state={state}
          from={from}
          aliases={senders}
          minimized={composers.minimized.has(state.key)}
          discarded={composers.discarded.has(state.key)}
          onMinimize={(value) => composers.minimize(state.key, value)}
          onClose={() => {
            onLeave();
            composers.remove(state.key);
          }}
          onDiscard={(restore) => composers.discard(state.key, restore)}
          onNotice={onNotice}
          onDraftId={(id) =>
            composers.setComposers((items) =>
              items.map((item) =>
                item.key === state.key ? { ...item, draftId: id } : item,
              ),
            )
          }
          onSaved={composers.refresh}
          onSend={(draftId, content) =>
            composers.send(state.key, draftId, content)
          }
        />
      ))}
    </div>
  );
}
