import { useContext, useState } from 'react';
import LigandContext from '../../context/LigandContext';
import TargetContext from '../../context/TargetContext';
import TrashContext from '../../context/TrashContext';
import { Badge, Button, Group, Modal, NavLink, Stack, Text } from '@mantine/core';
import { IconRefresh, IconTrash, IconArrowBackUp, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useDisclosure } from '@mantine/hooks';


export default function CornerMenu({ onNavigate }: { onNavigate?: () => void }) {
  const [fileName, setFileName] = useState("Untitled");
  const [opened, { open, close }] = useDisclosure(false);
  const [trashOpened, { open: openTrash, close: closeTrash }] = useDisclosure(false);

  const { ligand, setLigand } = useContext(LigandContext);
  const { target, setTarget } = useContext(TargetContext);
  const { trash, restoreTrash, removeTrash, clearTrash } = useContext(TrashContext);

  async function resetApp() {
    if (
      !window.confirm(
        "Reset QITB? This clears any loaded molecule data, saved fingerprint settings, and this app's offline cache - useful if something looks stuck or out of date after an update."
      )
    ) {
      return;
    }

    try {
      localStorage.clear();
    } catch {
      // ignore - private browsing etc. can block storage access
    }

    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      // ignore
    }

    try {
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.unregister()));
      }
    } catch {
      // ignore
    }

    clearTrash();
    setLigand([]);
    setTarget({
      target_id: "",
      target_name: "",
      target_organism: "",
      data_source: "",
      pre_processed: false,
      scaffold_network: undefined,
      scaffCores: [],
      machine_learning: [],
      machine_learning_inference_type: "regression",
    });

    window.location.href = "/";
  }


  function saveWork(e) {
    e.preventDefault();
    const combinedJSON = { target_data: target, ligand_data: ligand, source: localStorage.getItem("dataSource"), fpPath: localStorage.getItem("path"), nBits: localStorage.getItem("nBits"), fp_type: localStorage.getItem("fingerprint") };
    const jsonString = JSON.stringify(combinedJSON, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const downloadLink = document.createElement('a');
    downloadLink.href = window.URL.createObjectURL(blob);
    downloadLink.download = fileName;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
  }

  return (
    <div style={{ maxHeight: '100vh', overflowY: 'auto' }}>
    <Group>
      <Group justify="center" align="center">
        <span>{target.target_name}</span>
        <span>Number of Molecules: {ligand.length}</span>
        {target.pre_processed && (<Button onClick={() => open()}>
          Save Work <img height="30px" width="30px" src="/save_disk.svg"></img>
        </Button>)}
      </Group>
      <NavLink label="Data Setup">
        <NavLink component={Link} href="/tools/load_data" label="Load New Data" onClick={onNavigate} />
        <NavLink component={Link} href="/tools/preprocess" label="Generate Fingerprints" onClick={onNavigate} />
        <NavLink component={Link} href="/tools/toc" label="Molecules Table" onClick={onNavigate} />
      </NavLink>

      {target.pre_processed && (
        <>
          <NavLink label="Distribution Histograms">
            <NavLink component={Link} href="/tools/activity" label="Activity" onClick={onNavigate} />
            <NavLink component={Link} href="/tools/tanimoto" label="Similarity" onClick={onNavigate} />
          </NavLink>

          <NavLink label="Chemical Space Maps">
            <NavLink component={Link} href="/tools/dim-red/pca" label="PCA" onClick={onNavigate} />
            <NavLink component={Link} href="/tools/dim-red/tsne" label="t-SNE" onClick={onNavigate} />
          </NavLink>

          <NavLink label="Structural Analysis">
            <NavLink component={Link} href="/tools/mma" label="Common Motifs" onClick={onNavigate} />
            <NavLink component={Link} href="/tools/scaff_net" label="Scaffold Tree" onClick={onNavigate} />
          </NavLink>

          <NavLink label="Machine Learning">
            <NavLink component={Link} href="/tools/ml/fp" label="Train a Model" onClick={onNavigate} />
            <NavLink component={Link} href="/tools/ml/gnn" label="Graph Neural Network (Beta)" onClick={onNavigate} />
          </NavLink>

          <NavLink label="Model Predictions">
            <NavLink component={Link} href="/tools/screen" label="Predict from Dataset" onClick={onNavigate} />
            {/* {/* <NavLink component={Link} href="/tools/screen/cov_score" label="Coverage Score" /> */}
            <NavLink component={Link} href="/tools/generative_mol" label="Generative Chemistry (Beta)" onClick={onNavigate} />
          </NavLink>

          <Modal opened={opened} onClose={close}>
            <form onSubmit={saveWork} className='ml-forms' style={{ width: "18vw" }}>
              <label htmlFor='save_label'>File Name</label>
              <input className='input' id="save_label" onChange={(e) => setFileName(e.target.value)} defaultValue="Untitled"></input>
              <input type="submit" onSubmit={saveWork} className='button' value="Download File" />
            </form>
          </Modal>
        </>
      )}

      <NavLink
        label={
          <Group gap={6} wrap="nowrap">
            <span>Recycle Bin</span>
            {trash.length > 0 && <Badge size="xs" circle>{trash.length}</Badge>}
          </Group>
        }
        leftSection={<IconTrash size={16} />}
        onClick={() => {
          onNavigate?.();
          openTrash();
        }}
      />

      <NavLink
        label="Reset App"
        leftSection={<IconRefresh size={16} />}
        onClick={() => {
          onNavigate?.();
          resetApp();
        }}
      />

      <Modal opened={trashOpened} onClose={closeTrash} title="Recycle Bin" size="lg">
        {trash.length === 0 ? (
          <Text size="sm" c="dimmed">Nothing deleted this session yet.</Text>
        ) : (
          <Stack gap="xs">
            <Group justify="flex-end">
              <Button size="xs" variant="subtle" color="red" onClick={clearTrash}>
                Empty Recycle Bin
              </Button>
            </Group>
            {trash.map((entry) => (
              <Group key={entry.id} justify="space-between" wrap="nowrap" gap="sm" p="xs" style={{ border: "1px solid var(--mantine-color-default-border)", borderRadius: 4 }}>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" truncate title={entry.label}>{entry.label}</Text>
                  <Text size="xs" c="dimmed">{entry.kind} · {new Date(entry.deletedAt).toLocaleTimeString()}</Text>
                </div>
                <Group gap={4} wrap="nowrap">
                  <Button size="xs" variant="light" leftSection={<IconArrowBackUp size={14} />} onClick={() => restoreTrash(entry.id)}>
                    Restore
                  </Button>
                  <Button size="xs" variant="subtle" color="red" leftSection={<IconX size={14} />} onClick={() => removeTrash(entry.id)}>
                    Delete Forever
                  </Button>
                </Group>
              </Group>
            ))}
          </Stack>
        )}
      </Modal>
    </Group>
    </div>
  )
}