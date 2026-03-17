(function () {
  const MV = window.MV = window.MV || {};

  class AudioVisualizer {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'audioVisualizer';
      this.canvas.width = 300;
      this.canvas.height = 100;
      this.ctx = this.canvas.getContext('2d');
      
      // Style the floating canvas
      Object.assign(this.canvas.style, {
        position: 'fixed',
        top: '64px',
        right: '22px',
        left: 'auto',
        zIndex: '150',
        background: 'rgba(5, 5, 10, 0.8)',
        border: '1px solid rgba(0, 170, 255, 0.3)',
        borderRadius: '8px',
        boxShadow: '0 4px 15px rgba(0,0,0,0.5)',
        backdropFilter: 'blur(5px)',
        pointerEvents: 'none',
        display: 'block'
      });
      
      document.body.appendChild(this.canvas);
      this.dataArray = null;
    }

    show() { this.canvas.style.display = 'block'; }
    hide() { this.canvas.style.display = 'none'; }

    update() {
      if (!MV.masterAnalyser) return;
      if (!this.dataArray) {
        this.dataArray = new Uint8Array(MV.masterAnalyser.frequencyBinCount);
      }
      
      MV.masterAnalyser.getByteFrequencyData(this.dataArray);
      
      let sum = 0;
      for (let i = 0; i < this.dataArray.length; i++) sum += this.dataArray[i];
      if (sum > 0 && !this._hadSignal) {
        console.warn('[Visualizer] SIGNAL DETECTED. First sum: ' + sum);
        this._hadSignal = true;
      }
      
      const ctx = this.ctx;
      const w = this.canvas.width;
      const h = this.canvas.height;
      
      ctx.clearRect(0, 0, w, h);
      
      // Draw background text
      ctx.font = '10px Outfit';
      ctx.fillStyle = 'rgba(0, 170, 255, 0.5)';
      ctx.fillText('GROUND TRUTH SPECTROGRAPH', 10, 15);

      const barWidth = (w / this.dataArray.length) * 2.5;
      let x = 0;
      
      for (let i = 0; i < this.dataArray.length; i++) {
        const barHeight = (this.dataArray[i] / 255) * h;
        
        ctx.fillStyle = `hsla(${200 + (i * 2)}, 100%, 60%, 0.8)`;
        ctx.fillRect(x, h - barHeight, barWidth, barHeight);
        
        x += barWidth + 1;
      }
    }
  }

  MV.AudioVisualizer = new AudioVisualizer();
})();
