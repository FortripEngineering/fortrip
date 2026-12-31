<script def>
{
  "navigationBarTitleText": "Fortrip"
}
</script>

<script setup>
import { createAgent } from '../../lib/agent.js';
import { createApi } from '../../lib/api.js';
import { CLIENT_ID, request } from '../../lib/config.js';
import { hush, listen, model, say } from '../../lib/device.js';
import { createFlow } from '../../lib/flow.js';
import { createMcp } from '../../lib/mcp.js';
import { inBeijing } from '../../lib/heard.js';
import { fitTo, rowsOn, weekday } from '../../lib/text.js';

function today() {
  const { date } = inBeijing(Date.now());
  return `${date}（周${weekday(date)}）`;
}

export default {
  data: { title: 'Fortrip', lines: [], rows: [], position: '', rest: '', busy: '', steps: [] },

  onLoad() {
    const api = createApi({ request, storage: localStorage, clientId: CLIENT_ID });
    const mcp = createMcp({ api, storage: localStorage });
    this.flow = createFlow({
      api,
      agent: createAgent({ mcp, api, model, today }),
      open: mcp.open,
      listen,
      hush,
      say,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      render: ({ title, lines, items, index, busy, steps }) => {
        fitTo(window.innerWidth, window.innerHeight);
        const { first, count } = rowsOn(lines, items.map(({ label }) => label), index);
        this.setData({
          title,
          lines,
          rows: items.slice(first, first + count).map(({ label }, i) => ({ label, index: first + i, state: first + i === index ? 'row active' : 'row' })),
          position: items.length > count ? `${index + 1}/${items.length}` : '',
          rest: items.length > first + count ? `▼ 下面还有 ${items.length - first - count} 项，继续滑动查看` : '',
          busy: busy ? `${busy}…` : '',
          steps,
        });
      },
    });
    this.flow.start();
  },

  onUnload() {
    this.flow.stop();
  },

  onKeyUp(event) {
    const { code } = event;
    if (code === 'ArrowDown') this.flow.move(1);
    else if (code === 'ArrowUp') this.flow.move(-1);
    else if (code === 'Enter') this.flow.choose();
    // On the first screen Backspace keeps its default: it closes the app.
    else if (code !== 'Backspace' || !this.flow.back()) return;
    event.preventDefault();
  },

  tap(event) {
    this.flow.choose(Number(event.currentTarget.dataset.index));
  },
};
</script>

<page>
  <view class="page">
    <view class="head">
      <text class="title">{{title}}</text>
      <text class="position">{{position}}</text>
    </view>
    <view ink:if="{{busy}}" class="body">
      <text ink:for="{{steps}}" class="line">{{item}}</text>
      <text class="busy">{{busy}}</text>
    </view>
    <view ink:else class="body">
      <text ink:for="{{lines}}" class="line">{{item}}</text>
      <view class="rows">
        <view ink:for="{{rows}}" class="{{item.state}}" data-index="{{item.index}}" bindtap="tap">
          <text class="label">{{item.label}}</text>
        </view>
      </view>
      <text class="line">{{rest}}</text>
    </view>
  </view>
</page>

<style>
.page {
  box-sizing: border-box;
  width: 100%;
  min-height: 100%;
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  color: rgba(64, 255, 94, 0.72);
  background: #000000;
  font-size: 14px;
}
.head {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 8px;
}
.title {
  flex: 1;
  font-size: 20px;
  font-weight: 500;
  color: #40ff5e;
}
.position {
  font-size: 12px;
}
.busy {
  padding-top: 12px;
  font-size: 16px;
}
.body {
  display: flex;
  flex-direction: column;
}
.line {
  line-height: 20px;
}
.rows {
  display: flex;
  flex-direction: column;
  margin-top: 8px;
}
.row {
  padding: 5px 8px;
  border: 1px solid rgba(64, 255, 94, 0.24);
  border-radius: 4px;
  margin-bottom: 4px;
}
.active {
  border-color: #40ff5e;
  background: rgba(64, 255, 94, 0.12);
  color: #40ff5e;
}
</style>
