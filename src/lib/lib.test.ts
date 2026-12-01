import { describe, expect, it } from "vitest";
import { planPlayback } from "./playback";
import { formatTime, parseLinks, titleFromFile, isAudioFile } from "./util";

const both = { audience: true, stage: true };

describe("planPlayback", () => {
  it("vídeo nos dois: som só no público", () => {
    const p = planPlayback("video", "both", "audience", both);
    expect(p.master).toBe("audience");
    expect(p.roles.audience).toEqual({ showVideo: true, muted: false, master: true });
    expect(p.roles.stage).toEqual({ showVideo: true, muted: true, master: false });
    expect(p.missing).toEqual([]);
  });

  it("vídeo só no retorno: o público toca só o som e mantém o fundo", () => {
    const p = planPlayback("video", "stage", "audience", both);
    expect(p.roles.audience).toEqual({ showVideo: false, muted: false, master: true });
    expect(p.roles.stage).toEqual({ showVideo: true, muted: true, master: false });
  });

  it("vídeo só no público: o retorno não faz nada", () => {
    const p = planPlayback("video", "audience", "audience", both);
    expect(p.roles.stage).toBeUndefined();
    expect(p.roles.audience?.showVideo).toBe(true);
  });

  it("música: só o mestre toca, sem imagem", () => {
    const p = planPlayback("audio", "both", "stage", both);
    expect(p.master).toBe("stage");
    expect(p.roles).toEqual({ stage: { showVideo: false, muted: false, master: true } });
  });

  it("som escolhido num ecrã escondido passa para o outro", () => {
    const p = planPlayback("video", "both", "audience", { audience: false, stage: true });
    expect(p.master).toBe("stage");
    expect(p.roles.stage).toEqual({ showVideo: true, muted: false, master: true });
    expect(p.missing).toEqual(["audience"]);
  });

  it("sem ecrãs visíveis não toca nada", () => {
    const p = planPlayback("video", "both", "audience", { audience: false, stage: false });
    expect(p.master).toBeNull();
    expect(p.roles).toEqual({});
  });
});

describe("util", () => {
  it("parseLinks tira links de texto colado e sem repetidos", () => {
    const t = "https://youtu.be/abc\n  https://www.youtube.com/watch?v=x1, texto https://youtu.be/abc";
    expect(parseLinks(t)).toEqual(["https://youtu.be/abc", "https://www.youtube.com/watch?v=x1"]);
    expect(parseLinks("sem links")).toEqual([]);
  });

  it("formatTime", () => {
    expect(formatTime(75)).toBe("1:15");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(null)).toBe("–:––");
  });

  it("titleFromFile tira a extensão e o [id]", () => {
    expect(titleFromFile("C:\\v\\Hino de Louvor [dQw4w9WgXcQ].mp4")).toBe("Hino de Louvor");
    expect(titleFromFile("/x/musica.mp3")).toBe("musica");
  });

  it("isAudioFile", () => {
    expect(isAudioFile("a.M4A")).toBe(true);
    expect(isAudioFile("a.mp4")).toBe(false);
  });
});
