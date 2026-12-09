/** Local manual-contract controls over the current Contract Atelier owner.
 * Storage and exact-unit house accounting stay in the injected domain. */
export function mountManualContractTools({ documentRoot, windowRoot, panel, createHost, studio, onChange, onError }) {
  const el = (tag, label, className = "contract-atelier-empty") => {
    const node = documentRoot.createElement(tag);
    node.className = className;
    if (label !== undefined) node.textContent = label;
    if (["button", "input", "select", "summary"].includes(tag)) node.setAttribute("style", "min-height:44px");
    return node;
  };
  const input = (label, value = "") => {
    const node = el("input", undefined, "contract-atelier-text-input");
    node.setAttribute("aria-label", label); node.placeholder = label; node.value = value;
    return node;
  };
  const button = (label, run) => {
    const node = el("button", label, "contract-atelier-action"); node.type = "button";
    node.addEventListener("click", () => { try { run(); } catch (error) { onError(String(error?.message ?? error)); } });
    return node;
  };
  const storageStatus = el("p");
  storageStatus.setAttribute("role", "status"); storageStatus.dataset.manualContractStorage = "true";
  panel.append(storageStatus);

  if (studio.exportState && studio.importState) {
    const backup = el("details", undefined, "contract-atelier-backup");
    backup.append(el("summary", "Save or restore manual contract rehearsals", "contract-atelier-section-label"));
    backup.append(el("p", "Back up manually authored contracts, stakes, exact house declarations and resolutions. Import replaces only this manual collection after replay validation. Approved outcome books, awards and token balances keep their own history."));
    const text = el("textarea", undefined, "contract-atelier-text-input");
    text.setAttribute("aria-label", "Manual contract backup JSON"); text.setAttribute("rows", "5"); text.setAttribute("maxlength", "2000000");
    text.setAttribute("style", "width:100%;box-sizing:border-box"); text.dataset.manualContractBackup = "true";
    const exportButton = button("Export manual contract backup", () => {
      const raw = studio.exportState(); text.value = raw; backup.open = true;
      if (windowRoot.Blob && windowRoot.URL?.createObjectURL) {
        const url = windowRoot.URL.createObjectURL(new windowRoot.Blob([raw], { type: "application/json" }));
        const link = el("a"); link.href = url; link.download = "matumbo-manual-contracts.json"; link.click();
        (windowRoot.setTimeout ?? globalThis.setTimeout)(() => windowRoot.URL.revokeObjectURL(url), 1000);
      }
      onChange("export", "Backup generated. Save the downloaded JSON or copy the backup text.");
    });
    exportButton.dataset.manualContractExport = "true";
    const importButton = button("Replace manual contracts from backup", () => {
      studio.importState(text.value); onChange("import", "Manual contract backup replayed and restored.");
    });
    importButton.dataset.manualContractImport = "true";
    const reloadButton = button("Reload saved manual contracts", () => {
      studio.reloadFromStorage(); onChange("reload", "Saved manual contracts reloaded.");
    });
    reloadButton.dataset.manualContractReload = "true";
    backup.append(exportButton, text, importButton, reloadButton); panel.append(backup);
  }

  const houseOptions = el("details", undefined, "contract-atelier-box");
  houseOptions.append(el("summary", "Optional house accounting", "contract-atelier-section-label"));
  houseOptions.append(el("p", "For contracts opened as house: record declared rehearsal capital and contributions in exact hundredths. These declarations do not move or reserve tokens. Investor payouts are unavailable."));
  const mode = el("select", undefined, "contract-atelier-select-input");
  mode.setAttribute("aria-label", "Manual contract house mode"); mode.dataset.manualHouseMode = "true";
  for (const [value, label] of [["", "No house accounting"], ["single", "Single house"], ["pool", "House pool"]]) {
    const option = el("option", label); option.value = value; mode.append(option);
  }
  mode.value = "";
  const capacity = input("House capacity in rehearsal credits", "100"); capacity.inputMode = "decimal";
  houseOptions.append(mode, capacity); (createHost ?? panel).append(houseOptions);
  let operationSequence = 0;
  const nextOperationId = () => `manual:${windowRoot.crypto?.randomUUID?.() ?? `${Date.now()}:${++operationSequence}`}`;

  function renderHouseAccounting(card, contract) {
    const pool = contract.housePool;
    if (!pool) return;
    const box = el("section", undefined, "contract-atelier-box"); box.dataset.manualHouseAccounting = "true";
    box.append(el("h3", "House accounting · simulated declarations", "contract-atelier-section-label"));
    box.append(el("p", `${pool.committedCapitalUnits}/${pool.capacityUnits} rehearsal-credit subunits committed; ${pool.availableCapitalUnits} declared subunits available. No balance was reserved.`));
    for (const row of pool.contributors) box.append(el("p", `${row.house}: ${row.committedCapitalUnits} committed / ${row.declaredCapitalUnits} declared subunits; ownership ${row.ownershipNumerator}/${row.ownershipDenominator || 0}.`));
    box.append(el("p", pool.investorPayouts.reason));
    if (contract.status === "open") {
      const house = input("House name"); house.maxLength = 64;
      const capital = input("Declared house capital in rehearsal credits"); capital.inputMode = "decimal";
      const amount = input("House contribution in rehearsal credits"); amount.inputMode = "decimal";
      const register = button("Register declared house capital", () => {
        studio.registerHouse({ contractId: contract.id, house: house.value, capital: capital.value, operationId: nextOperationId() });
        onChange("house", "House capital declaration recorded in exact rehearsal units.");
      });
      const contribute = button("Record house contribution", () => {
        studio.joinHousePool({ contractId: contract.id, house: house.value, amount: amount.value, operationId: nextOperationId() });
        onChange("house", "House contribution recorded. No token balance was moved or reserved.");
      });
      box.append(house, capital, register, amount, contribute);
    }
    card.append(box);
  }

  return Object.freeze({
    readCreateOptions: () => mode.value ? { housePool: { mode: mode.value, capacity: capacity.value } } : {},
    renderHouseAccounting,
    renderStorageStatus(state) {
      const saving = state.persistence ?? { mode: "memory", status: "session-only" };
      const label = saving.mode === "browser" && ["saved", "restored"].includes(saving.status) ? "saved in this browser"
        : saving.status === "held" ? "saved history held" : "in memory; export to keep";
      storageStatus.textContent = `${state.open} open · ${state.resolved} resolved · Manual atelier: ${label}.${saving.error ? ` ${saving.error}.` : ""} Reset applies only to manual rehearsals when the shared outcome desk is connected.`;
    },
  });
}
