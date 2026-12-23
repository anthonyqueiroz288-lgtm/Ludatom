/**
 * LUDATOM Sync — plugin do Obsidian (sem passo de build).
 *
 * Instalação: copie esta pasta para <cofre>/.obsidian/plugins/ludatom/ e ative o plugin.
 * Configure a URL do servidor e o token gerado em Configurações → Integração com Obsidian.
 *
 * O plugin só lê/escreve a pasta escolhida dentro do cofre e nunca sobrescreve o LUDATOM em
 * caso de conflito: grava um arquivo .conflict.md e avisa o usuário.
 */
const { Plugin, PluginSettingTab, Setting, Notice, TFile, normalizePath, requestUrl } = require("obsidian");

const DEFAULT_SETTINGS = {
  serverUrl: "",
  token: "",
  folder: "Ludatom",
  syncOnStart: false,
};

module.exports = class LudatomSyncPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new LudatomSettingTab(this.app, this));

    this.addCommand({ id: "pull-notes", name: "Puxar notas do LUDATOM", callback: () => void this.pullNotes() });
    this.addCommand({ id: "push-notes", name: "Enviar notas para o LUDATOM", callback: () => void this.pushNotes() });

    if (this.settings.syncOnStart) {
      this.app.workspace.onLayoutReady(() => void this.pullNotes());
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  headers() {
    return { Authorization: `Bearer ${this.settings.token}`, "Content-Type": "application/json" };
  }

  async ensureFolder() {
    const path = normalizePath(this.settings.folder);
    if (!this.app.vault.getAbstractFileByPath(path)) {
      await this.app.vault.createFolder(path).catch(() => undefined);
    }
    return path;
  }

  async pullNotes() {
    if (!this.settings.serverUrl || !this.settings.token) {
      new Notice("LUDATOM: configure a URL do servidor e o token.");
      return;
    }
    try {
      const response = await requestUrl({
        url: `${this.settings.serverUrl.replace(/\/$/, "")}/api/v1/notes`,
        method: "GET",
        headers: this.headers(),
      });
      const data = response.json;
      const folder = await this.ensureFolder();
      let created = 0;
      let updated = 0;
      let conflicts = 0;

      for (const entry of data.entries || []) {
        const relative = entry.externalPath && entry.externalPath.startsWith(this.settings.folder)
          ? entry.externalPath
          : `${this.settings.folder}/${entry.externalPath || `${entry.title}.md`}`;
        const path = normalizePath(relative);
        const markdown = `# ${entry.title}\n\n${entry.body || ""}\n\n<!-- ludatom:${entry.hash} -->\n`;
        const existing = this.app.vault.getAbstractFileByPath(path);

        if (!(existing instanceof TFile)) {
          await this.app.vault.create(path, markdown);
          created += 1;
          continue;
        }
        const current = await this.app.vault.read(existing);
        const remoteHash = entry.hash;
        const marker = /<!-- ludatom:([a-f0-9]+) -->/.exec(current);
        const localHash = marker ? marker[1] : null;

        if (localHash === remoteHash) continue;
        if (localHash && current.replace(/\n?<!-- ludatom:[a-f0-9]+ -->\n?$/, "").trim() !== `# ${entry.title}\n\n${entry.body || ""}`.trim()) {
          // Local content changed since last sync: keep both versions.
          await this.app.vault.create(path.replace(/\.md$/, `.conflict-${Date.now()}.md`), markdown);
          conflicts += 1;
          continue;
        }
        await this.app.vault.modify(existing, markdown);
        updated += 1;
      }
      new Notice(`LUDATOM: ${created} criadas, ${updated} atualizadas, ${conflicts} conflito(s) em ${folder}.`);
    } catch (error) {
      new Notice(`LUDATOM: falha ao puxar notas (${error.status || error.message || "erro"}).`);
    }
  }

  async pushNotes() {
    if (!this.settings.serverUrl || !this.settings.token) {
      new Notice("LUDATOM: configure a URL do servidor e o token.");
      return;
    }
    const folderPath = normalizePath(this.settings.folder);
    const files = this.app.vault.getMarkdownFiles().filter((file) => file.path.startsWith(`${folderPath}/`) || file.path === folderPath);
    if (files.length === 0) {
      new Notice("LUDATOM: nenhuma nota na pasta configurada.");
      return;
    }
    const payload = { files: [] };
    for (const file of files) {
      const content = await this.app.vault.read(file);
      const heading = /^#{1,3}\s+(.+)$/m.exec(content);
      payload.files.push({
        path: file.path,
        title: heading ? heading[1].trim() : file.basename,
        content,
        kind: /miss[ãa]o|quest/i.test(file.basename) ? "quest" : /pista|clue/i.test(file.basename) ? "clue" : "note",
        mtime: file.stat.mtime,
      });
    }
    try {
      const response = await requestUrl({
        url: `${this.settings.serverUrl.replace(/\/$/, "")}/api/v1/notes`,
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(payload),
      });
      const data = response.json;
      new Notice(`LUDATOM: ${data.pushed} enviadas, ${data.skipped} sem alteração, ${data.conflicts.length} conflito(s).`);
      if (data.conflicts.length > 0) {
        new Notice(`Conflitos preservados no LUDATOM (nada foi sobrescrito): ${data.conflicts.map((item) => item.path).join(", ")}`, 8000);
      }
    } catch (error) {
      new Notice(`LUDATOM: falha ao enviar notas (${error.status || error.message || "erro"}).`);
    }
  }
};

class LudatomSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "LUDATOM Sync" });

    new Setting(containerEl)
      .setName("URL do servidor")
      .setDesc("Ex.: https://ludatom.exemplo.com")
      .addText((text) =>
        text.setPlaceholder("https://...").setValue(this.plugin.settings.serverUrl).onChange(async (value) => {
          this.plugin.settings.serverUrl = value.trim();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Token de integração")
      .setDesc("Gerado em Configurações → Integração com Obsidian. Pode ser revogado a qualquer momento.")
      .addText((text) => {
        text.inputEl.type = "password";
        text.setValue(this.plugin.settings.token).onChange(async (value) => {
          this.plugin.settings.token = value.trim();
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Pasta no cofre")
      .setDesc("Somente notas desta pasta são enviadas, e as notas recebidas são gravadas nela.")
      .addText((text) =>
        text.setValue(this.plugin.settings.folder).onChange(async (value) => {
          this.plugin.settings.folder = value.trim() || "Ludatom";
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Puxar notas ao iniciar")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.syncOnStart).onChange(async (value) => {
          this.plugin.settings.syncOnStart = value;
          await this.plugin.saveSettings();
        }),
      );

    containerEl.createEl("p", {
      text: "Conteúdo do mestre (visibilidade 'só o mestre') é gravado no LUDATOM como privado. Nada é lido do seu cofre sem que você execute um comando.",
    });
  }
}
