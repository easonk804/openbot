import { describe, expect, it } from "vitest";
import {
  pickGoogleChatText,
  pickFeishuText,
  pickLineText,
  pickMatrixText,
  pickSignalText,
  pickTeamsText,
  pickWhatsAppText,
} from "./webhooks.js";

describe("gateway webhooks", () => {
  it("extracts whatsapp inbound text messages", () => {
    const messages = pickWhatsAppText({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: "123456",
                    id: "wamid-1",
                    timestamp: "1700000000",
                    type: "text",
                    text: { body: "hello" },
                  },
                  {
                    from: "123456",
                    id: "wamid-2",
                    type: "image",
                    text: { body: "ignored" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "whatsapp",
      peer: "123456",
      peerKind: "dm",
      body: "hello",
      id: "wamid-1",
    });
  });

  it("extracts googlechat text message", () => {
    const messages = pickGoogleChatText({
      type: "MESSAGE",
      space: { name: "spaces/AAA", type: "ROOM" },
      message: {
        name: "spaces/AAA/messages/1",
        sender: { name: "users/123" },
        text: "hi from gchat",
      },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "googlechat",
      peer: "spaces/AAA",
      peerKind: "group",
      body: "hi from gchat",
    });
  });

  it("extracts teams text message", () => {
    const messages = pickTeamsText({
      id: "teams-msg-1",
      text: "hello teams",
      from: { id: "user-1" },
      conversation: { id: "conv-1", conversationType: "personal" },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "teams",
      peer: "conv-1",
      peerKind: "dm",
      body: "hello teams",
    });
  });

  it("extracts matrix text message", () => {
    const messages = pickMatrixText({
      event_id: "$event",
      room_id: "!room:example.org",
      content: { body: "hello matrix" },
      is_direct: false,
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "matrix",
      peer: "!room:example.org",
      peerKind: "group",
      body: "hello matrix",
    });
  });

  it("extracts signal text message", () => {
    const messages = pickSignalText({
      envelope: {
        source: "+123456",
        timestamp: 1700000000,
        dataMessage: { message: "hello signal" },
      },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "signal",
      peer: "+123456",
      peerKind: "dm",
      body: "hello signal",
    });
  });

  it("extracts line text message", () => {
    const messages = pickLineText({
      events: [
        {
          webhookEventId: "line-e-1",
          timestamp: 1700000000,
          source: { type: "user", userId: "U123" },
          message: { type: "text", id: "m123", text: "hello line" },
        },
      ],
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "line",
      peer: "U123",
      peerKind: "dm",
      body: "hello line",
      id: "line-e-1",
    });
  });

  it("extracts feishu text message", () => {
    const messages = pickFeishuText({
      header: { event_id: "feishu-e-1" },
      event: {
        message: {
          message_id: "om_123",
          chat_type: "p2p",
          content: { text: "hello feishu" },
        },
        sender: { sender_id: { open_id: "ou_123" } },
      },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channelId: "feishu",
      peer: "ou_123",
      peerKind: "dm",
      body: "hello feishu",
    });
  });
});
