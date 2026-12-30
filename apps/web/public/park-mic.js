// AudioContext runs at 16 kHz. Send 100 ms PCM frames off the audio thread.
class ParkMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(1600);
    this.index = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const x of input) {
      this.frame[this.index++] = Math.round(Math.max(-1, Math.min(1, x)) * 32767);
      if (this.index === this.frame.length) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(1600);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor("park-mic", ParkMic);
