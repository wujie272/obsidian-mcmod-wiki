// 生成笔记的测试用最小模板（插件现在只认库里选的 .md 模板文件）
module.exports = `---
title: "{{title}}"
aliases: {{aliases}}
来源: {{sourceLabel}}
{{sourceKey}}: {{url}}
类型: {{type}}
平台: {{platform}}
运作方式: {{loader}}
状态: {{status}}
标签: {{tagsYaml}}
---

# {{title}}{{titleEnSuffix}}

![cover]({{cover}})

{{lead}}
{{bodySection}}

## 相关链接

{{links}}

## 备注
`;
