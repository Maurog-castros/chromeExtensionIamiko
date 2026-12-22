// Checks for a new release each time the panel opens. Nothing changes without a click.
const HOST = "cl.iamiko.activity";

const ask = message => chrome.runtime.sendNativeMessage(HOST, message);

function showCard(text, label, action) {
  document.querySelector("#updateCard")?.remove();
  const card = document.createElement("section");
  card.id = "updateCard";
  card.className = "approval-card";
  card.setAttribute("role", "status");
  const eyebrow = document.createElement("div");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "Actualización";
  const summary = document.createElement("p");
  summary.textContent = text;
  const actions = document.createElement("div");
  actions.className = "approval-actions";
  const later = document.createElement("button");
  later.textContent = action ? "Ahora no" : "Cerrar";
  later.onclick = () => card.remove();
  actions.append(later);
  if (action) {
    const accept = document.createElement("button");
    accept.className = "approve";
    accept.textContent = label;
    accept.onclick = async () => {
      later.disabled = accept.disabled = true;
      try {
        await action(message => { summary.textContent = message; });
      } catch (error) {
        summary.textContent = `No se pudo actualizar. ${error.message}`;
      }
      later.disabled = accept.disabled = false;
    };
    actions.append(accept);
  }
  card.append(eyebrow, summary, actions);
  document.querySelector("#messages").before(card);
}

export async function checkForUpdate(isBusy) {
  const {installType} = await chrome.management.getSelf();
  if (installType !== "development") return;
  const current = chrome.runtime.getManifest().version;
  const busy = "Termina o detén la tarea en curso antes de actualizar.";

  const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), {cache: "no-store"})).json();
  if (disk.version !== current) {
    showCard(`La versión ${disk.version} ya está en la carpeta local y usas la ${current}. ¿Quieres recargar la extensión? El panel se cerrará.`,
      "Recargar", async say => isBusy() ? say(busy) : chrome.runtime.reload());
    return;
  }

  const reply = await ask({type: "update-check"});
  if (reply?.update === "unsupported" || reply?.update === "current") return;
  if (reply?.update !== "available") throw new Error(reply?.message || "Componente local desactualizado.");
  const found = `Hay una versión nueva, ${reply.tag}. Usas la ${current}.`;
  if (reply.blocked) {
    showCard(`${found} No se puede instalar: ${reply.blocked}`);
    return;
  }
  showCard(`${found} ¿Quieres actualizar? El panel se cerrará y podrás volver a abrirlo.`, "Actualizar", async say => {
    if (isBusy()) return say(busy);
    say(`Instalando ${reply.tag}…`);
    const result = await ask({type: "update-apply", tag: reply.tag});
    if (result?.update !== "applied") throw new Error(result?.message || "El componente local no respondió.");
    // A task may have started while Git was working.
    if (isBusy()) return say("Actualización descargada. Se aplicará cuando recargues la extensión.");
    chrome.runtime.reload();
  });
}
