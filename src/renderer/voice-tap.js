// Receive only the remote track. The silent output keeps the audio graph
// live without playing incoming speech before its transcript is checked.
class ReplyTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.data = new Float32Array(2048)
    this.at = 0
  }
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples)
      for (const sample of samples) {
        this.data[this.at++] = sample
        if (this.at === this.data.length) {
          this.port.postMessage(this.data, [this.data.buffer])
          this.data = new Float32Array(2048)
          this.at = 0
        }
      }
    return true
  }
}
registerProcessor('reply-tap', ReplyTap)
