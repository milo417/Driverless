<!-- check-prompt: internal -->

# RESEARCH-02：30000 以上的 DPI 怎么编码

2026-09-13。回答 `COVERAGE_SPEC.md` 第三节 B 层的问题：清单里 32000 / 40000 / 42000 / 50000 这些档位，DPI 在线上怎么写、步进变不变、有没有倍率位、上限从哪来。

**只读本地已有原件，没有联网、没有接设备、没有运行厂商程序。** 偏移是零起始 UTF-8 字节偏移，搜索片段是主要复核入口。

## 结论

本节仅描述下文已核对的 CompX page-command 分支，不适用于 ATK EEPROM16 或其他协议。ATK 的 PAW3950Ultra 编码另有 mode 倍率位；不能把这里的结论外推为全部鼠标的 DPI 编码规则。

1. **线上格式不变。** 还是裸的大端 16 位，每档 4 字节（X 高、X 低、Y 高、Y 低）。50000 是 `0xC350`，塞得进 16 位。已核对的编码函数把这四个字节直接用作 X/Y 数值，没有在该字段中编码倍率；仅凭字段长度不能排除其他协议或字段存在倍率。
2. **这条 CompX 编码路径没有倍率位。** 厂商的编码函数逐字节就是 `(n&65280)>>8` 和 `n&255`，和我们 `view.setUint16()` 完全一样。
3. **步进会变，从 50 变到 1。** 这一条直接打掉我们 `validCompxDpi` 里写死的 `value % 50 === 0`。
4. **上限来源取决于品牌、helper 和协议分支。** G-Wolves 的 149/80/153 表只在 `cm` 的旧协议分支使用；已收录 GW_056 的新协议分支沿用清单值，不能套用这张表。见 2.3 的 FIX-11 更正。

**没有一条通用规则。** 把 LAMZU 那张表套到另外两家会出错。

## 原件

目录根 `.mouselab-local/audit-snapshots-20260909/official-source/official/`。

| 代号 | 文件 | 作用 |
|---|---|---|
| L | `compx-lamzu/5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21.js` | LAMZU 传输层 |
| LU | `compx-lamzu/72374adedeee4f50795a59a4157540894a99f04f0c3485a1323a88fdc24b5577.js` | LAMZU UI 层 |
| WU | `compx-wlmouse-panel/6dc1f6ef35df574b23e7ce07634440419b38d75b18430d5ea7d6ffb163cd4c8a.js` | WLMouse UI 层 |
| GU | `gwolves/bc0525c09f6fd756175cfb28693f807ea79fc00aba855c418969502b0190b7e4.js` | G-Wolves UI 层 |

## 一、线上格式：确认不变

**LU @ `function de(n)`**，逐字节：

```js
function de(n){let i=[];return i[0]=(n&65280)>>8,i[1]=n&255,i}
```

调用点（LU，搜 `setDPIStageInfo`）每档推四个字节：

```js
s=de(Number(...value)),r=de(Number(...valueY)),
e.DPIXYActive ? (p[u++]=s[0],p[u++]=s[1],p[u++]=r[0],p[u++]=r[1])
             : (p[u++]=s[0],p[u++]=s[1],p[u++]=s[0],p[u++]=s[1])
```

传输层（L，搜 `setDPIStageInfo`）只负责装帧，不碰数值：

```js
i[2]=2,i[3]=26,i[4]=1,i[5]=1,i[6]=profile,i[7]=count;
for(let c=0;c<o;c++) i[8+c]=n[c];
```

`i[3]=26`、`i[4]=1`、`i[5]=1` 和我们 `compx-codec.ts` 里 `frame.set([0,0,2,26,1,1,profile,count])` 一致，随后 `view.setUint16(8+index*4, ...)` 也一致。

**上述 CompX 路径的扩展可以沿用数值编码，但是否放宽校验仍须逐型号核实固件、能力查询和步进；不能推广到 ATK EEPROM16。**

## 二、三个品牌，三张不同的传感器表

### 2.1 LAMZU：代号 0/1/2/4，步进由传感器决定

LU，搜 `getSensorModel`：

```js
if(e.cardData.IsSensorModelCmd){
  let w=yield e.cardData.hidHelper.getSensorModel();
  e.SensorLodCSSStatus=!1, e.DPIStep=50, e.SensorType="0",
  w==0||(
    w==1 ? (e.cardData.LOD="1;2",     e.cardData.DPIMax="26000", e.SensorType="3395")
  : w==2 ? (e.cardData.LOD="0.7;1;2", e.cardData.DPIMax="30000", e.SensorType="3950")
  : w==4 && (
      e.SensorType="3955",
      e.cardData.LOD="0.7;1;1.3;1.5;1.7",
      e.cardData.DPIMax!="50000" && (e.cardData.DPIMax="40000"),
      e.cardData.ModelNameCN.includes("ORCUS") && e.cardData.pid==54 && (e.cardData.DPIMax="50000", e.cardData.bhopWheelEnable=!0),
      e.SensorLodCSSStatus=!0,
      e.DPIStep=1))
}
```

| 代号 | 传感器 | DPIMax | LOD | **DPIStep** |
|---:|---|---|---|---:|
| 0 | 未知 | 清单值 | 清单值 | 50 |
| 1 | 3395 | 26000 | 1;2 | 50 |
| 2 | 3950 | 30000 | 0.7;1;2 | 50 |
| 4 | **3955** | **40000**（清单已写 50000 就保持 50000；ORCUS 且 pid==54 强制 50000） | 0.7;1;1.3;1.5;1.7 | **1** |

读法（L，搜 `getSensorModel`）：

```js
r[2]=2,r[3]=1,r[4]=1,r[5]=143; ... return o[7-t.hidIndex]
```

`143` 是 `0x8f`，和我们 `compx-codec.ts` 的 `'sensor-model':[1,0x8f,1]` 一致；回复取 `o[7-hidIndex]`。

### 2.2 WLMouse：只有 1/2 两档，步进由 UI 目录名决定

WU，搜 `getSensorModel`：

```js
getSensorModel(); y==0||(
  y==1 ? (e.cardData.LOD="1;2",     e.cardData.DPIMax="26000")
       : y==2 && (e.cardData.LOD="0.7;1;2", e.cardData.DPIMax="30000"))
}
e.cardData.UIFolder!="WLX_HUANM" ? e.DPISliderStep=50 : e.DPISliderStep=1
```

**没有代号 4 分支。** HUAN M 的 50000 来自清单行本身，不是传感器查询；它的步进 1 是按 **`UIFolder=="WLX_HUANM"`** 判定的，和传感器无关。

变量名也不同：LAMZU 叫 `DPIStep`，WLMouse 叫 `DPISliderStep`。

### 2.3 G-Wolves：FIX-11 更正——先判协议分支，再解释传感器表

2026-09-14 在 main `b8eca41c2d4d58dec038f83ce0bfa25c4e6337a9` 上复核。**原摘录漏掉了最外层 `!isNewProtocol` 条件；将它外推到已收录的 5608/5617 是错误结论。** 本条只补证据与注释，不增加设备查询、不改变运行时能力。

除上表 GU 外，本节使用下列原件（同一个 `gwolves/` 目录，文件名为 SHA256 加扩展名；清单原件也存于 `.mouselab-local/official-web-full-20260909/gwolves/b49278c4f180.json`）：

| 代号 | SHA256 | 作用 |
|---|---|---|
| G | `1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3` | helper 与型号选择 |
| GM | `b49278c4f1806ea79226188f1245a458daeac1ea86dc30a635f7d384ef8155d7` | 64,849 字节型号清单 |

#### 问题一：现有限制的来历，以及哪份说法正确

`git log -S 'no sensor-model query' -- lib/protocols/compx-codec.ts` 和 `git blame` 都追到导入提交 `55b932f`。导入的 `research/protocol-extraction/gwolves/gw056-controls-source-facts.json:484` 已写明 `No profile85 or sensor-model query for GW_056`。这只能追溯实现边界，不能单凭这句话证明设备不响应。

本次直接复核原件的完整链条：

- GM，搜索 `"UIFolder": "GW_056"`（空白不敏感）及 `"PIDWired": "5608"`：HTXU 行为 `XVI=1`、`IsNewProtocol=1`、`IsSensorModelCmd=0`、接收器 `5617`、`DPIMax=30000`。
- G @1646516，搜索 `C=parseInt(h.XVI,10)`；@1648059 `C==0?Fr=new Die:Fr=new cm`。这些端点选择 `cm`。
- G @1652163，搜索 `Fr.isNewProtocol=h.IsNewProtocol=="1"`，将清单的协议字段写入 helper。
- GU @170658，搜索 `e.cardData.nXVI==1?r=yield ft():r=yield Ca()`，XVI=1 进入 `ft()`。
- GU @153420，搜索以下完整门控。**只有 `isNewProtocol=false` 才查询并应用传感器表**；GW_056 为 true，跳过。

```js
if(!e.cardData.hidHelper.isNewProtocol){
  e.tmpModel=yield e.cardData.hidHelper.getSensorModel();
  let s=e.tmpModel[11-e.cardData.hidHelper.hidIndex];
  e.sensorModel=s;
  // s==0 keeps catalog capabilities; nonzero values select the table below.
}
```

| 旧协议返回代号 | DPIMax | LOD | Competitive / SensorAngle |
|---:|---:|---|---|
| 0 | 保留清单 | 保留清单 | 保留清单 |
| 149 | 26000 | 1;2 | 关闭 |
| 80 | 30000 | 0.7;1;2 | 打开 |
| 153 | 21000 | 1;2 | 关闭 |
| 其它非零 | 30000 | 0.7;1;2 | 打开 |

表的搜索锚点仍为 GU `s==149?`、`s==80?`、`s==153?`，153 分支 @153832。`IsSensorModelCmd=0` 是附加清单事实；**真正跳过该分支的条件是 `isNewProtocol`，不能把未被这段 UI 消费的字段当作门控。**

因此现有“GW_056 不发送 sensor-model 查询”的实现范围有依据，原报告对该范围的冲突推论应撤回。“设备一定不响应任何传感器查询”则仍未证明。

#### 问题二：不是 0x8f，也不能只改偏移

G @1393635，搜索 `"getSensorModel"`，唯一实现属于 `cm`，原文请求与返回为：

```js
let r=new Uint8Array(64),n=new Uint8Array(64);
r[1]=7,r[2]=129,r[3]=1;
yield t.setReportOld(r);
yield t.mySleep(t.commonDelay);
let o=yield t.getReportOld(n);
return o=yield t.retrySetGetOld(r,o),o;
```

`setReportOld` @1376288、`getReportOld` @1376524 都用 Feature Report 0；请求载荷开头是 **`[0,7,129,1,...]`**。这是旧报文格式，不是 CompX page1 / command0x8f。GUI 在**完整回复数组**上取 `[11-hidIndex]`，未剥离 report-ID 时索引 11，剥离时索引 10。

当前 `compx-codec.ts` 的 `READS['sensor-model']=[1,0x8f,1]` 会生成 **`[0,0,2,1,1,143,...]`**。`decodeCompxReply` 先从索引 6 截取 payload，`decodeCompxSetting` 要求单字节并取 `payload[0]`。它们是 LAMZU 那条有证据的 page-command 形态，**不能把旧报文原始索引 10/11 直接塞进这个解码器**。

未找到证明 GW_056 服务 page1/0x8f 的原件；也没有向实机发送该查询。结论是“不具备新增查询的依据”，不是“实测查询失败”。

#### 问题三：153 属于哪些实体型号，能否落到 5608/5617

GM 中 XVI=1、IsNewProtocol=0 的旧协议行与 GW_056 是不同清单分支。满足该条件只说明 UI 会走传感器查询，**不说明某型号一定返回 153**。当前原件没有把 153 与具体实体型号、USB PID 或固件版本绑定；不能据此点名某款鼠标，也不能断言任何未测固件绝不返回它。

能确定的是：**已收录 5608/5617 的厂商初始化不会应用 153→21000 这张表**。所以“这两个端点已存在 21000 被放宽到 30000 的缺陷”不成立为已证实问题；降为未建立适用性的研究线索。保留 GW_056 清单能力，不修改传感器查询、DPI 校验、LOD 或模式门控。

原先“G-Wolves 的表没有 40000，所以所有 40000 必来自清单”的推论也撤回：本表只覆盖旧协议分支，不能约束 XVI=0 的另一 helper 或新协议型号。

## 三、这对我们的代码意味着什么

### 3.1 要改的是校验，不是编码

`lib/protocols/compx-codec.ts:133`：

```ts
export function validCompxDpi(value:number, max = 30000):boolean {
  return Number.isInteger(value) && value >= 50 && value <= max && value % 50 === 0;
}
```

三处和厂商对不上：

| | 我们 | 厂商 |
|---|---|---|
| 上限 | 写死默认 30000 | 由传感器代号或清单决定，最高 50000 |
| 步进 | 写死 `% 50` | 3955 档是 **1**；HUAN M 也是 1 |
| 下限 | 50 | 滑块 `min:100`（LU，搜 `min:100`，两处滑块都是） |

`:188` 的 `write.dpiMax > 30000` 同理。

**注意这是读写不对称的典型场景**（`FIX_02_REVIEW.md` 模板第 4 条）：一台 3955 鼠标里完全可能存着 30050 这种不是 50 倍数的值，我们现在连读都读不过去。

### 3.2 FIX-06 的传感器表不完整

FIX-06（PR #7）实现了 KO-ONE 的代号 1→26000、2→30000。**代号 4 没处理。** KO-ONE 走的是 `koone-r11` 方言，和 LAMZU 是不是同一张表**本轮没有证据**，不能直接套。这条要单独核。

### 3.3 厂商自己也不自洽，不要照抄

LU 里 X 轴输入框用 `Math.floor(Number(i)/e.DPIStep)*e.DPIStep`，**Y 轴输入框却写死 `Math.floor(Number(i)/50)*50`**（LU，搜 `/50)*50`）。同一个界面上 X 能填 1 的倍数、Y 只能填 50 的倍数。

这是厂商的 bug，不是协议规则。**我们要实现的是协议，不是复刻这个不一致。**

## 四、还没回答的

**Attack Shark 的 42000 不在本轮范围。** M5 Ultra / R5 Ultra / R8（`373e:0050/0051/0046/0047/003b`）声明 42000，但 Attack Shark 走的是 `gearhub` / `attackshark` 那条线，不是 CompX 的 Feature0 通道，得单独查。

**G-Wolves 40000 档不能由旧协议传感器表推断。** 原先“只能来自清单”的论证已在 2.3 撤回；其它 helper 与型号的能力来源须分别追踪。

**没有任何实机验证。** 以上全部是源码静态阅读。源码选择行为不等于硬件准入、实际描述符、响应可靠性或持久性。

## 五、建议的下一步

按依赖排：

1. **先做读取侧放宽**，把 `validCompxDpi` 的步进和上限改成由连接后的能力决定，读取路径不再因为不是 50 的倍数而拒绝。这一条不碰写入，风险最低。
2. **再做 LAMZU 代号 4 的写入支持**，证据在本文第 2.1 节，最完整。
3. **WLMouse 的 HUAN M** 要按 `UIFolder` 判步进，而我们的候选表里没有 `UIFolder` 字段，需要先补。
4. **G-Wolves 的 21000 档仅为旧协议研究线索。** 2.3 已确认不能套到已收录的 GW_056 5608/5617；当前候选上限是 30000，也不是原文所说的默认 26000。没有实体型号映射前，不作为这两个端点的已证实缺陷。
5. **Attack Shark 单开一条。**
