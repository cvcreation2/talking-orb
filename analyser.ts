/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
/**
 * Analyser class for live audio visualisation.
 */
export class Analyser {
  private analyser: AnalyserNode;
  private bufferLength = 0;
  private dataArray: Uint8Array;
  private timeDomainArray: Uint8Array;

  constructor(node: AudioNode, fftSize: number = 32) {
    this.analyser = node.context.createAnalyser();
    this.analyser.fftSize = fftSize;
    this.bufferLength = this.analyser.frequencyBinCount;
    this.dataArray = new Uint8Array(this.bufferLength);
    this.timeDomainArray = new Uint8Array(this.analyser.fftSize);
    node.connect(this.analyser);
  }

  update() {
    this.analyser.getByteFrequencyData(this.dataArray);
    this.analyser.getByteTimeDomainData(this.timeDomainArray);
  }

  get data() {
    return this.dataArray;
  }

  get waveform() {
    return this.timeDomainArray;
  }
}
