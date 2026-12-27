class Base {}
class Plugin extends Base { constructor(){ super(); this.app={}; } addRibbonIcon(){} addCommand(){} addSettingTab(){} registerEvent(){} async loadData(){return{};} async saveData(){} }
class PluginSettingTab { constructor(app, plugin){ this.app=app; this.plugin=plugin; } }
class Setting { constructor(){} setName(){return this;} setDesc(){return this;} addText(){return this;} addDropdown(){return this;} addToggle(){return this;} addButton(){return this;} addComponent(){return this;} }
class Modal { constructor(app){ this.app=app; } }
class Notice { constructor(){} hide(){} }
class MarkdownView {}
function requestUrl(){ return Promise.resolve({status:200,text:''}); }
function normalizePath(p){ return p; }
class SecretComponent { constructor(app, el){ this.app=app; this.el=el; } setValue(){ return this; } onChange(){ return this; } }
class FuzzySuggestModal { constructor(app){ this.app=app; this.opened=false; } setPlaceholder(t){ this.placeholder=t; return this; } open(){ this.opened=true; } close(){ this.opened=false; } }
module.exports = { Plugin, PluginSettingTab, Setting, Modal, Notice, MarkdownView, requestUrl, normalizePath, SecretComponent, FuzzySuggestModal };
