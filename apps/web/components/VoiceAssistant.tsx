"use client";

import { useEffect, useRef, useState } from "react";
import { streamVoiceInput } from "@/lib/voice-input";

interface Recording { stop: (submit: boolean) => void }
const outputRate = 24_000;

export function useVoice(send: (text: string, context: AudioContext) => void) {
  const [transcribing, setTranscribing] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [status, setStatus] = useState("");
  const [opening, setOpening] = useState(false);
  const preparing = useRef(false);
  const transcribe = useRef<ReturnType<typeof streamVoiceInput>>(null);
  const audio = useRef<AudioContext>(null);
  const record = useRef<Recording>(null);
  const spoken = useRef<AbortController>(null);

  useEffect(() => () => {
    record.current?.stop(false);
    setStatus("");
    transcribe.current?.cancel();
    stopSound();
  }, []);

  function stopSound() {
    setSpeaking(false);
    spoken.current?.abort();
    spoken.current = null;
    if (audio.current?.state !== "closed") void audio.current?.close();
    audio.current = null;
  }

  function openAudio() {
    stopSound();
    const context = new AudioContext();
    audio.current = context;
    return { context, resumed: context.resume() };
  }

  async function speak(text: string, unlocked?: AudioContext) {
    let request: AbortController | undefined;
    let context: AudioContext | undefined;
    try {
      if (unlocked && (audio.current !== unlocked || unlocked.state === "closed")) return;
      const playback = unlocked ? { context: unlocked, resumed: unlocked.resume() } : openAudio();
      context = playback.context;
      request = new AbortController();
      setSpeaking(true);
      spoken.current = request;
      await playback.resumed;
      const response = await fetch("/api/agent/voice?mode=speak", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 700) }), signal: request.signal,
      });
      if (!response.ok || !response.body) throw new Error("播报失败");
      const reader = response.body.getReader();
      let next = context.currentTime + 0.04;
      let leftover: number | undefined;
      while (!request.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        let bytes = value;
        if (leftover != null) {
          bytes = new Uint8Array(value.length + 1);
          bytes[0] = leftover;
          bytes.set(value, 1);
        }
        leftover = bytes.length % 2 ? bytes[bytes.length - 1] : undefined;
        if (bytes.length < 2) continue;
        const buffer = context.createBuffer(1, Math.floor(bytes.length / 2), outputRate);
        const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < channel.length; i++) channel[i] = words.getInt16(i * 2, true) / 32768;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        next = Math.max(next, context.currentTime + 0.02);
        source.start(next);
        next += buffer.duration;
      }
      window.setTimeout(() => { if (spoken.current === request) stopSound(); }, Math.max(0, (next - context.currentTime) * 1000 + 100));
    } catch {
      if (!request?.signal.aborted) { setStatus("语音播报暂不可用。"); }
      if (spoken.current === request) stopSound();
    }
  }

  async function microphone() {
    if (record.current) { record.current.stop(true); return; }

    if (preparing.current || transcribe.current) return;
    if (!navigator.mediaDevices) {
      setStatus("麦克风不可用，请输入文字。");
      return;
    }
    setOpening(true);
    preparing.current = true;
    setStatus("");
    let stream: MediaStream | undefined;
    try {
      const unlock = openAudio();
      void unlock.resumed.catch(() => {});
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const { context } = unlock;
      if (audio.current !== context) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      await unlock.resumed;
      const capture = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(2048, 1, 1);
      const silent = context.createGain();
      silent.gain.value = 0;
      const recording = stream;
      const upload = streamVoiceInput(context.sampleRate, (partial) => setStatus(partial));
      transcribe.current = upload;
      let sampleCount = 0;
      let voiced = 0, quiet = 0;
      // End a spoken command after a pause. Short noises alone never trigger a submit.

      processor.onaudioprocess = (event) => {
        const samples = Float32Array.from(event.inputBuffer.getChannelData(0));
        sampleCount += samples.length;
        upload.append(samples);
        const rms = Math.sqrt(samples.reduce((sum,n) => sum + n*n,0) / samples.length);
        if (rms > 0.018) { voiced += samples.length; quiet = 0; }
        else quiet += samples.length;
        if (voiced > context.sampleRate * 0.24 && quiet > context.sampleRate * 1.15)
          record.current?.stop(true);
      };
      capture.connect(processor);
      processor.connect(silent);
      silent.connect(context.destination);
      const timer = window.setTimeout(() => record.current?.stop(true), 12000);
      record.current = {
        stop(submit) {
          window.clearTimeout(timer);
          record.current = null;
          setListening(false);
          processor.onaudioprocess = null;
          processor.disconnect();
          silent.disconnect();
          capture.disconnect();
          recording.getTracks().forEach((track) => track.stop());
          if (!submit || sampleCount < context.sampleRate / 10) {
            upload.cancel();
            transcribe.current = null;
            if (audio.current === context) stopSound();
            if (submit) { setStatus("录音太短，请再说一次。"); }
            return;
          }
          setTranscribing(true);
          setStatus("正在转写…");

          void upload.finish().then((text) => {
            if (upload.signal.aborted) return;
            if (text) { setStatus(""); send(text, context); }
            else {
              setStatus("未听清，请再说一次。");
              if (audio.current === context) stopSound();
            }
          }).catch((error: unknown) => {
            if (transcribe.current === upload) {
              setStatus(error instanceof Error ? error.message : "未能识别语音，可以重试或输入文字。");
              if (audio.current === context) stopSound();
            }
          }).finally(() => {
            if (transcribe.current === upload) transcribe.current = null;
            setTranscribing(false);
          });
        },
      };
      setListening(true);
      setStatus("正在听，停顿后自动发送，也可以点击结束。");

    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      stopSound();
      setStatus("麦克风不可用，可以输入文字。");
    } finally { setOpening(false); preparing.current = false; }
  }

  return { status, listening, speaking, transcribing, opening, microphone, speak, stopSound, setStatus };
}
