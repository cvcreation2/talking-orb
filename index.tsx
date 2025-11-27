/* tslint:disable */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {GoogleGenAI, LiveServerMessage, Modality, Session} from '@google/genai';
import {LitElement, css, html} from 'lit';
import {customElement, state} from 'lit/decorators.js';
import {createBlob, decode, decodeAudioData} from './utils';
import './visual-3d';

declare const process: any;

@customElement('gdm-live-audio')
export class GdmLiveAudio extends LitElement {
  @state() isRecording = false;
  @state() status = '';
  @state() error = '';
  @state() isMenuOpen = false;

  // Configuration State
  @state() config = {
    systemInstruction: 'You are a helpful and friendly AI assistant.',
    voiceName: 'Orus',
    sphereColor: '#000010',
    glowColor: '#4dafff',
    temperature: 0.8,
    topP: 0.95,
    topK: 40,
  };

  private client: GoogleGenAI;
  private session?: Session;
  // Fix: Cast window to any to access webkitAudioContext
  private inputAudioContext = new (window.AudioContext ||
    (window as any).webkitAudioContext)({sampleRate: 16000});
  private outputAudioContext = new (window.AudioContext ||
    (window as any).webkitAudioContext)({sampleRate: 24000});
  @state() inputNode = this.inputAudioContext.createGain();
  @state() outputNode = this.outputAudioContext.createGain();
  private nextStartTime = 0;
  private mediaStream?: MediaStream | null;
  private sourceNode?: MediaStreamAudioSourceNode | null;
  private scriptProcessorNode?: ScriptProcessorNode | null;
  private sources = new Set<AudioBufferSourceNode>();

  static styles = css`
    :host {
      display: block;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
    }

    #status {
      position: absolute;
      bottom: 5vh;
      left: 0;
      right: 0;
      z-index: 10;
      text-align: center;
      color: rgba(255, 255, 255, 0.7);
      font-family: monospace;
      pointer-events: none;
    }

    .controls {
      z-index: 10;
      position: absolute;
      bottom: 10vh;
      left: 0;
      right: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-direction: column;
      gap: 10px;

      button {
        outline: none;
        border: 1px solid rgba(255, 255, 255, 0.2);
        color: white;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.1);
        width: 64px;
        height: 64px;
        cursor: pointer;
        font-size: 24px;
        padding: 0;
        margin: 0;
        transition: background 0.2s, transform 0.1s;
        backdrop-filter: blur(5px);

        &:hover {
          background: rgba(255, 255, 255, 0.25);
        }
        
        &:active {
            transform: scale(0.95);
        }
      }

      button[disabled] {
        display: none;
      }
    }
    
    /* Branding Styles */
    .branding {
      position: absolute;
      top: 30px;
      right: 30px;
      z-index: 20;
      text-align: right;
      pointer-events: none;
    }
    
    .branding h1 {
      margin: 0;
      font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      font-size: 1.8rem;
      font-weight: 800;
      background: linear-gradient(135deg, #fff 0%, #a5d8ff 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      text-shadow: 0 0 20px rgba(77, 175, 255, 0.3);
      letter-spacing: 1px;
    }
    
    .branding p {
      margin: 0;
      font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      font-size: 0.9rem;
      color: #4dafff;
      font-weight: 300;
      letter-spacing: 2px;
      text-transform: uppercase;
      opacity: 0.8;
    }

    /* Sidebar Styles */
    .menu-toggle {
        position: absolute;
        top: 20px;
        left: 20px;
        z-index: 20;
        background: rgba(0, 0, 0, 0.5);
        border: 1px solid rgba(255,255,255,0.2);
        color: white;
        padding: 10px;
        border-radius: 8px;
        cursor: pointer;
        backdrop-filter: blur(5px);
    }
    
    .sidebar {
        position: absolute;
        top: 0;
        left: 0;
        bottom: 0;
        width: 340px;
        background: rgba(16, 12, 20, 0.85);
        backdrop-filter: blur(15px);
        z-index: 15;
        transform: translateX(-100%);
        transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        border-right: 1px solid rgba(255,255,255,0.1);
        display: flex;
        flex-direction: column;
        box-shadow: 10px 0 30px rgba(0,0,0,0.5);
    }
    
    .sidebar.open {
        transform: translateX(0);
    }
    
    .sidebar-header {
        padding: 20px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid rgba(255,255,255,0.1);
    }
    
    .sidebar-header h2 {
        margin: 0;
        font-size: 1.2rem;
        color: white;
        font-weight: 300;
        letter-spacing: 1px;
    }
    
    .sidebar-content {
        flex: 1;
        padding: 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 24px;
    }
    
    .config-section h3 {
        color: #888;
        font-size: 0.8rem;
        text-transform: uppercase;
        margin-bottom: 12px;
        letter-spacing: 1px;
    }
    
    .input-group {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    
    .input-group label {
        color: #ccc;
        font-size: 0.9rem;
        display: flex;
        justify-content: space-between;
    }

    .input-group label span {
        color: #666;
        font-size: 0.8rem;
    }
    
    textarea {
        background: rgba(0,0,0,0.3);
        border: 1px solid rgba(255,255,255,0.2);
        border-radius: 8px;
        padding: 12px;
        color: white;
        font-family: sans-serif;
        resize: vertical;
        min-height: 100px;
    }
    
    select, input[type="text"] {
        background: rgba(0,0,0,0.3);
        border: 1px solid rgba(255,255,255,0.2);
        color: white;
        padding: 10px;
        border-radius: 8px;
        cursor: pointer;
    }

    input[type="range"] {
        width: 100%;
        accent-color: #4dafff;
    }

    input[type="text"][readonly] {
        color: #888;
        cursor: default;
    }
    
    .color-picker {
        display: flex;
        align-items: center;
        gap: 10px;
        background: rgba(0,0,0,0.3);
        padding: 8px;
        border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.1);
    }
    
    input[type="color"] {
        -webkit-appearance: none;
        border: none;
        width: 32px;
        height: 32px;
        background: none;
        cursor: pointer;
    }
    
    input[type="color"]::-webkit-color-swatch-wrapper {
        padding: 0;
    }
    
    input[type="color"]::-webkit-color-swatch {
        border: none;
        border-radius: 4px;
    }
    
    .apply-btn {
        margin-top: auto;
        background: linear-gradient(135deg, #4dafff, #2d6eff);
        color: white;
        border: none;
        padding: 14px;
        border-radius: 8px;
        cursor: pointer;
        font-weight: bold;
        transition: opacity 0.2s;
        text-align: center;
    }
    
    .apply-btn:hover {
        opacity: 0.9;
    }

    .close-btn {
        background: none;
        border: none;
        color: #888;
        cursor: pointer;
        font-size: 20px;
    }
    .close-btn:hover { color: white; }
  `;

  constructor() {
    super();
    this.initAudio();
    this.client = new GoogleGenAI({
      apiKey: process.env.API_KEY,
    });
    this.initSession();
  }

  private initAudio() {
    this.nextStartTime = this.outputAudioContext.currentTime;
  }

  private async initSession() {
    const model = 'gemini-2.5-flash-native-audio-preview-09-2025';

    try {
      this.session = await this.client.live.connect({
        model: model,
        callbacks: {
          onopen: () => {
            this.updateStatus('Session Active');
          },
          onmessage: async (message: LiveServerMessage) => {
            const audio =
              message.serverContent?.modelTurn?.parts?.[0]?.inlineData;

            if (audio) {
              this.nextStartTime = Math.max(
                this.nextStartTime,
                this.outputAudioContext.currentTime,
              );

              const audioBuffer = await decodeAudioData(
                decode(audio.data),
                this.outputAudioContext,
                24000,
                1,
              );
              const source = this.outputAudioContext.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(this.outputNode);
              source.addEventListener('ended', () => {
                this.sources.delete(source);
              });

              source.start(this.nextStartTime);
              this.nextStartTime = this.nextStartTime + audioBuffer.duration;
              this.sources.add(source);
            }

            const interrupted = message.serverContent?.interrupted;
            if (interrupted) {
              for (const source of this.sources.values()) {
                source.stop();
                this.sources.delete(source);
              }
              this.nextStartTime = 0;
            }
          },
          onerror: (e: ErrorEvent) => {
            this.updateError(e.message);
          },
          onclose: (e: CloseEvent) => {
            this.updateStatus('Session Closed');
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {prebuiltVoiceConfig: {voiceName: this.config.voiceName}},
          },
          // Hard-coding the developer identity
          systemInstruction: this.config.systemInstruction + '\n\nIMPORTANT: You are running on Google API and are developed by Cvcreation.',
          generationConfig: {
            temperature: this.config.temperature,
            topP: this.config.topP,
            topK: this.config.topK,
          },
        },
      });
    } catch (e: any) {
      console.error(e);
      this.updateError(e.message || 'Connection failed');
    }
  }

  private updateStatus(msg: string) {
    this.status = msg;
  }

  private updateError(msg: string) {
    this.error = msg;
  }

  private async startRecording() {
    if (this.isRecording) {
      return;
    }

    this.inputAudioContext.resume();

    this.updateStatus('Requesting microphone access...');

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });

      this.updateStatus('Microphone access granted. Starting capture...');

      this.sourceNode = this.inputAudioContext.createMediaStreamSource(
        this.mediaStream,
      );
      this.sourceNode.connect(this.inputNode);

      const bufferSize = 256;
      this.scriptProcessorNode = this.inputAudioContext.createScriptProcessor(
        bufferSize,
        1,
        1,
      );

      this.scriptProcessorNode.onaudioprocess = (audioProcessingEvent) => {
        if (!this.isRecording) return;
        // Check if session is available before sending input
        if (!this.session) return;

        const inputBuffer = audioProcessingEvent.inputBuffer;
        const pcmData = inputBuffer.getChannelData(0);

        this.session.sendRealtimeInput({media: createBlob(pcmData)});
      };

      this.sourceNode.connect(this.scriptProcessorNode);
      this.scriptProcessorNode.connect(this.inputAudioContext.destination);

      this.isRecording = true;
      this.updateStatus('🔴 Listening...');
    } catch (err: any) {
      console.error('Error starting recording:', err);
      this.updateStatus(`Error: ${err.message}`);
      this.stopRecording();
    }
  }

  private stopRecording() {
    if (!this.isRecording && !this.mediaStream && !this.inputAudioContext)
      return;

    this.updateStatus('Stopping recording...');

    this.isRecording = false;

    if (this.scriptProcessorNode && this.sourceNode && this.inputAudioContext) {
      this.scriptProcessorNode.disconnect();
      this.sourceNode.disconnect();
    }

    this.scriptProcessorNode = null;
    this.sourceNode = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    this.updateStatus('Paused');
  }

  private reset() {
    this.session?.close();
    this.initSession();
    this.updateStatus('Session Reset');
  }
  
  private toggleMenu() {
    this.isMenuOpen = !this.isMenuOpen;
  }

  private updateConfig(key: keyof typeof this.config, value: any) {
    this.config = {...this.config, [key]: value};
  }

  private async applyConfig() {
    // Reconnect session to apply new system instruction/voice
    this.updateStatus('Applying changes...');
    if (this.session) {
        this.sources.forEach(s => s.stop());
        this.sources.clear();
        this.nextStartTime = this.outputAudioContext.currentTime;
    }
    
    await this.initSession();
    this.isMenuOpen = false;
  }

  render() {
    return html`
      <div>
        <!-- Menu Toggle -->
        <button class="menu-toggle" @click=${this.toggleMenu}>
            <svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24" fill="#ffffff"><path d="M120-240v-80h720v80H120Zm0-200v-80h720v80H120Zm0-200v-80h720v80H120Z"/></svg>
        </button>

        <!-- Branding Logo -->
        <div class="branding">
            <h1>CVcreation</h1>
            <p>Simply the best</p>
        </div>

        <!-- Sidebar -->
        <aside class="sidebar ${this.isMenuOpen ? 'open' : ''}">
            <div class="sidebar-header">
                <h2>Configuration</h2>
                <button class="close-btn" @click=${this.toggleMenu}>&times;</button>
            </div>
            
            <div class="sidebar-content">
                <div class="config-section">
                    <h3>Context</h3>
                    <div class="input-group">
                        <label>System Instruction</label>
                        <textarea 
                            .value=${this.config.systemInstruction}
                            @input=${(e: any) => this.updateConfig('systemInstruction', e.target.value)}
                            placeholder="Insert prompt below..."
                        ></textarea>
                    </div>
                </div>

                <div class="config-section">
                    <h3>Visuals</h3>
                    <div class="input-group">
                        <label>Sphere Color</label>
                        <div class="color-picker">
                            <input type="color" 
                                .value=${this.config.sphereColor}
                                @input=${(e: any) => this.updateConfig('sphereColor', e.target.value)}>
                            <span>${this.config.sphereColor}</span>
                        </div>
                    </div>
                    <div class="input-group">
                        <label>Glow Color</label>
                        <div class="color-picker">
                            <input type="color" 
                                .value=${this.config.glowColor}
                                @input=${(e: any) => this.updateConfig('glowColor', e.target.value)}>
                            <span>${this.config.glowColor}</span>
                        </div>
                    </div>
                </div>

                <div class="config-section">
                    <h3>Advanced</h3>
                    <div class="input-group">
                        <label>API Key</label>
                        <input type="text" value="Configured via Environment" readonly />
                    </div>
                    <div class="input-group">
                        <label>Voice</label>
                        <select 
                            .value=${this.config.voiceName}
                            @change=${(e: any) => this.updateConfig('voiceName', e.target.value)}>
                            <option value="Orus">Orus</option>
                            <option value="Puck">Puck</option>
                            <option value="Charon">Charon</option>
                            <option value="Kore">Kore</option>
                            <option value="Fenrir">Fenrir</option>
                            <option value="Zephyr">Zephyr</option>
                            <option value="Aoede">Aoede</option>
                            <option value="Leto">Leto</option>
                            <option value="Nereid">Nereid</option>
                        </select>
                    </div>
                    
                    <div class="input-group">
                        <label>Temperature <span>${this.config.temperature}</span></label>
                        <input type="range" min="0" max="2" step="0.1"
                            .value=${this.config.temperature}
                            @input=${(e: any) => this.updateConfig('temperature', parseFloat(e.target.value))}>
                    </div>
                    
                    <div class="input-group">
                        <label>Top P <span>${this.config.topP}</span></label>
                        <input type="range" min="0" max="1" step="0.05"
                            .value=${this.config.topP}
                            @input=${(e: any) => this.updateConfig('topP', parseFloat(e.target.value))}>
                    </div>
                    
                    <div class="input-group">
                        <label>Top K <span>${this.config.topK}</span></label>
                        <input type="range" min="1" max="100" step="1"
                            .value=${this.config.topK}
                            @input=${(e: any) => this.updateConfig('topK', parseInt(e.target.value))}>
                    </div>
                </div>

                <button class="apply-btn" @click=${this.applyConfig}>
                    Apply Changes & Reconnect
                </button>
            </div>
        </aside>

        <!-- Main Controls -->
        <div class="controls">
          <button
            id="resetButton"
            @click=${this.reset}
            ?disabled=${this.isRecording}>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              height="40px"
              viewBox="0 -960 960 960"
              width="40px"
              fill="#ffffff">
              <path
                d="M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z" />
            </svg>
          </button>
          <button
            id="startButton"
            @click=${this.startRecording}
            ?disabled=${this.isRecording}>
            <svg
              viewBox="0 0 100 100"
              width="32px"
              height="32px"
              fill="#c80000"
              xmlns="http://www.w3.org/2000/svg">
              <circle cx="50" cy="50" r="50" />
            </svg>
          </button>
          <button
            id="stopButton"
            @click=${this.stopRecording}
            ?disabled=${!this.isRecording}>
            <svg
              viewBox="0 0 100 100"
              width="32px"
              height="32px"
              fill="#000000"
              xmlns="http://www.w3.org/2000/svg">
              <rect x="0" y="0" width="100" height="100" rx="15" />
            </svg>
          </button>
        </div>

        <div id="status"> ${this.status} ${this.error ? `| ${this.error}` : ''} </div>
        
        <gdm-live-audio-visuals-3d
          .inputNode=${this.inputNode}
          .outputNode=${this.outputNode}
          .sphereColor=${this.config.sphereColor}
          .glowColor=${this.config.glowColor}
        ></gdm-live-audio-visuals-3d>
      </div>
    `;
  }
}
