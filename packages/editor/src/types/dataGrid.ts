/** Available only after the grid's native file input and current table are mounted. */
export type DataGridActions = {
  readonly chooseFile: () => void;
  readonly exportTable: () => void;
};
