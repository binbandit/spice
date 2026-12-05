// The contract between the UI and the backend worker. Both sides import this file; nothing else crosses.
import {
  declareRpcEdge,
  rpcMethod,
  rpcNullableMethod,
  rpcOptional,
  rpcString,
  rpcType,
} from "@usespice/rpc";

export interface NoteSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
}

export interface Note extends NoteSummary {
  readonly body: string;
}

export const notesEdge = declareRpcEdge("notes", {
  methods: {
    list: rpcMethod<readonly NoteSummary[]>().noArgs,
    get: rpcNullableMethod<Note>().args({ id: rpcString() }),
    create: rpcMethod<Note>().args({ title: rpcString() }),
    update: rpcMethod<Note>().args({
      id: rpcString(),
      title: rpcOptional(rpcString()),
      body: rpcOptional(rpcString()),
    }),
    remove: rpcMethod<null>().args({ id: rpcString() }),
  },
  events: rpcType<{
    changed: { readonly note: Note };
    removed: { readonly id: string };
  }>(),
});

/** Failure codes the notes edge replies with, besides the `edge/*` ones. */
export const NOTE_NOT_FOUND = "notes/not-found";
