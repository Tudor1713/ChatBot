/* WorkBuddy 模型清单，由 tools/sync_catalog.py 生成，勿手改 */
window.WB_MODEL_CATALOG = {
"object": "catalog",
"source": "http://127.0.0.1:8788/v1",
"updated": "2026-12-07T19:24:57+08:00",
"count": 24,
"groups": [
{
"tier": "free",
"label": "免费",
"models": [
"hy3",
"hy4-preview-f",
"hy4flash-free"
]
},
{
"tier": "light",
"label": "轻量",
"models": [
"hy4flash",
"glm-5.3-flash",
"minimax-m3.1-flash",
"space-bunny",
"deepseek-v4.1-flash",
"mimo-v2.6-pro",
"minimax-m3",
"hy4std"
]
},
{
"tier": "main",
"label": "标准",
"models": [
"step-5",
"minimax-m4",
"deepseek-v4-pro",
"kimi-k2.6",
"kimi-k2.7"
]
},
{
"tier": "premium",
"label": "旗舰",
"models": [
"glm-5.3",
"glm-5.4",
"glm-5v-turbo",
"kimi-k2.8-preview",
"glm-5.1",
"glm-5.2",
"kimi-k3.1-pro",
"kimi-k3-1"
]
}
],
"models": [
{
"id": "hy3",
"name": "Hy3",
"credits": "x0.00",
"credits_value": 0.0,
"context_length": 192000,
"vision": true,
"reasoning_efforts": [
"low",
"high"
],
"free": true,
"tier": "free",
"tier_label": "免费"
},
{
"id": "hy4-preview-f",
"name": "Hy4 preview",
"credits": "x0.00",
"credits_value": 0.0,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"high"
],
"free": true,
"tier": "free",
"tier_label": "免费"
},
{
"id": "hy4flash-free",
"name": "Hy4 flash",
"credits": "x0.00",
"credits_value": 0.0,
"context_length": 960000,
"vision": true,
"reasoning_efforts": [
"high"
],
"free": true,
"tier": "free",
"tier_label": "免费"
},
{
"id": "hy4flash",
"name": "Hy4 flash",
"credits": "x0.03",
"credits_value": 0.03,
"context_length": 960000,
"vision": true,
"reasoning_efforts": [
"high"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "glm-5.3-flash",
"name": "GLM-5.3-Flash",
"credits": "x0.08",
"credits_value": 0.08,
"context_length": 1000000,
"vision": false,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "minimax-m3.1-flash",
"name": "MiniMax-M3.1-Flash",
"credits": "x0.08",
"credits_value": 0.08,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"medium",
"high",
"xhigh",
"max"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "space-bunny",
"name": "Space-Bunny",
"credits": "x0.08",
"credits_value": 0.08,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"medium",
"high",
"xhigh",
"max"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "deepseek-v4.1-flash",
"name": "DeepSeek-V4.1-Flash",
"credits": "x0.11",
"credits_value": 0.11,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "mimo-v2.6-pro",
"name": "Xiaomi MiMo-V2.6-Pro",
"credits": "x0.13",
"credits_value": 0.13,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "minimax-m3",
"name": "MiniMax-M3",
"credits": "x0.25",
"credits_value": 0.25,
"context_length": 512000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "hy4std",
"name": "Hy4",
"credits": "x0.29",
"credits_value": 0.29,
"context_length": 960000,
"vision": true,
"reasoning_efforts": [
"high"
],
"free": false,
"tier": "light",
"tier_label": "轻量"
},
{
"id": "step-5",
"name": "Step-5",
"credits": "x0.33",
"credits_value": 0.33,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"medium",
"high",
"xhigh",
"max"
],
"free": false,
"tier": "main",
"tier_label": "标准"
},
{
"id": "minimax-m4",
"name": "MiniMax-M4",
"credits": "x0.35",
"credits_value": 0.35,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"medium",
"high",
"xhigh",
"max"
],
"free": false,
"tier": "main",
"tier_label": "标准"
},
{
"id": "deepseek-v4-pro",
"name": "DeepSeek-V4-Pro",
"credits": "x0.51",
"credits_value": 0.51,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"high",
"xhigh"
],
"free": false,
"tier": "main",
"tier_label": "标准"
},
{
"id": "kimi-k2.6",
"name": "Kimi-K2.6",
"credits": "x0.52",
"credits_value": 0.52,
"context_length": 256000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "main",
"tier_label": "标准"
},
{
"id": "kimi-k2.7",
"name": "Kimi-K2.7-Code",
"credits": "x0.57",
"credits_value": 0.57,
"context_length": 256000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "main",
"tier_label": "标准"
},
{
"id": "glm-5.3",
"name": "GLM-5.3",
"credits": "x0.69",
"credits_value": 0.69,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "glm-5.4",
"name": "GLM-5.4",
"credits": "x0.69",
"credits_value": 0.69,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "glm-5v-turbo",
"name": "GLM-5v-Turbo",
"credits": "x0.71",
"credits_value": 0.71,
"context_length": 200000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "kimi-k2.8-preview",
"name": "Kimi-K2.8-Preview",
"credits": "x0.77",
"credits_value": 0.77,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "glm-5.1",
"name": "GLM-5.1",
"credits": "x0.79",
"credits_value": 0.79,
"context_length": 200000,
"vision": true,
"reasoning_efforts": [],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "glm-5.2",
"name": "GLM-5.2",
"credits": "x0.79",
"credits_value": 0.79,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"high",
"xhigh"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "kimi-k3.1-pro",
"name": "Kimi-K3.1-Pro",
"credits": "x0.97",
"credits_value": 0.97,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
},
{
"id": "kimi-k3-1",
"name": "Kimi-K3",
"credits": "x1.62",
"credits_value": 1.62,
"context_length": 1000000,
"vision": true,
"reasoning_efforts": [
"low",
"high",
"max"
],
"free": false,
"tier": "premium",
"tier_label": "旗舰"
}
]
};
