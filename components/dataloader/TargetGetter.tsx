import { useContext, useState } from "react";
import dummyData from "../utils/data.json";
import CompoundGetter from "./CompoundGetter";
import TargetContext from "../../context/TargetContext";
import NotificationContext from "../../context/NotificationContext";
import { useDisclosure } from '@mantine/hooks';
import { Modal, Loader } from '@mantine/core';
import { Table } from '@mantine/core';
import { Input, TextInput } from '@mantine/core';

export default function TargetGetter() {
  const [targetQuery, setTargetQuery] = useState("");
  const [targetDetails, setTargetDetails] = useState(dummyData.targets);
  const [loading, setLoading] = useState(false);
  const { target, setTarget } = useContext(TargetContext);
  const { pushNotification } = useContext(NotificationContext);

  const [opened, { open, close }] = useDisclosure(false);

  function fetchTarget(e) {
    e.preventDefault();
    if (!targetQuery || targetQuery.trim().length < 3) return;
    if (loading) return; // a second Enter while the first search is in flight

    setLoading(true);
    fetch(
      `https://www.ebi.ac.uk/chembl/api/data/target/search?format=json&q=${encodeURIComponent(targetQuery)}`,
    )
      .then((response) => {
        if (!response.ok) {
          throw new Error(`ChEMBL responded with status ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        let target_data = data.targets || [];
        setTargetDetails(target_data);
        setLoading(false);
      })
      .catch((error) => {
        console.error("Error:", error);
        setLoading(false);
        pushNotification({
          type: "warning",
          message:
            "ChEMBL's servers seem to be unavailable right now - this isn't an issue with QITB. Please try again in a little while.",
        });
      });
  }
  const resetAll = () => {
    setTargetDetails(dummyData.targets);
    setTargetQuery("");
    setLoading(false);
    setTarget({ target_id: "", target_name: "", target_organism: "", data_source: "", pre_processed: false, scaffold_network: "", scaffCores: [] });
  };

  return (
    <div className="data-loaders chembl-loader container">
      <form
        onSubmit={(e) => fetchTarget(e)}
        style={{
          width: "90%",
          display: "flex",
          gap: "10px",
          flexDirection: "column",
        }}
      >
        <h2>Browse protein targets from ChEMBL</h2>
        {/* @SZM I would love to be able to decrease the spacing between the header and the text here - looks odd. */}
        <p>Search and select your protein target of interest. 
        If ChEMBL has any small molecule data for your target, QITB will use it for analysis and visualisation.
        </p>
        <Input
          placeholder="Search for relevant words to your Target"
          value={targetQuery}
          onChange={(e) => setTargetQuery(e.target.value)}
          required={true}
          pattern=".{3,}"
        />
        {/* <Input
          type="submit"
          onSubmit={fetchTarget}
          className="button"
          value="Search for your Target"
        /> */}
      </form>

        {loading ? (
          <Loader size={100} />
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Target Name</Table.Th>
                <Table.Th>ChEMBL ID</Table.Th>
                <Table.Th>Organism</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {targetDetails.map((tars) => (
                <Table.Tr
                  key={tars.target_chembl_id}
                  onClick={() => {
                    setTarget({
                      ...target,
                      target_id: tars.target_chembl_id,
                      target_name: tars.pref_name,
                      target_organism: tars.organism,
                      pre_processed: false,
                    });
                    open();
                    setTargetDetails(dummyData.targets);
                    setTargetQuery("");
                  }}
                >
                  <Table.Td>{tars.pref_name}</Table.Td>
                  <Table.Td>{tars.target_chembl_id}</Table.Td>
                  <Table.Td>{tars.organism}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      <Modal size = "70%" opened={opened} onClose={() => {
        close();
        resetAll();
      }}>
        <CompoundGetter />
      </Modal>
    </div>
  );
}
