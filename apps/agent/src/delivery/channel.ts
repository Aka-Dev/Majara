import type { StoredDigest } from "@newsletter/core";

export interface DeliveryChannel {
  readonly name: string;
  send(digest: StoredDigest): Promise<void>;
}
