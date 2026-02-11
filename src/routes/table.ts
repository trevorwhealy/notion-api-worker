import { fetchPageById, fetchTableData, fetchNotionUsers } from "../api/notion";
import { parsePageId, getNotionValue, getRecordValue } from "../api/utils";
import {
  RowContentType,
  CollectionType,
  RowType,
  HandlerRequest,
  BlockType,
} from "../api/types";
import { createResponse } from "../response";

const resolveBlockValue = (block: any) => {
  const normalized = getRecordValue<any>(block);
  if (!normalized) return undefined;
  if (normalized.properties) return normalized;
  if (normalized.value && normalized.value.properties) return normalized.value;
  if (
    normalized.value &&
    normalized.value.value &&
    normalized.value.value.properties
  ) {
    return normalized.value.value;
  }
  return normalized;
};

export const getTableData = async (
  collection: CollectionType,
  collectionViewId: string,
  notionToken?: string,
  blockData?: BlockType,
  raw?: boolean
) => {
  const collectionValue = getRecordValue<any>(collection);

  const table = await fetchTableData(
    collectionValue.id,
    collectionViewId,
    notionToken,
    blockData
  );

  const collectionRows = collectionValue.schema;
  const collectionColKeys = Object.keys(collectionRows);

  const blockIds =
    table.result.reducerResults.collection_group_results.blockIds || [];

  const firstBlockId = blockIds[0];
  if (firstBlockId) {
    const firstRaw = table.recordMap.block[firstBlockId];
    const firstResolved = resolveBlockValue(firstRaw);
    console.log(
      `[table-debug] firstId=${firstBlockId} rawKeys=${Object.keys(
        firstRaw || {}
      ).join(",")} resolvedKeys=${Object.keys(firstResolved || {}).join(
        ","
      )} hasProps=${Boolean(
        firstResolved && firstResolved.properties
      )}`
    );
  }

  const tableArr: any[] = blockIds
    .map((id: string) => resolveBlockValue(table.recordMap.block[id]))
    .filter(Boolean);

  const tableData = tableArr.filter(
    (b) => b && b.properties && b.parent_id === collectionValue.id
  );

  const parentIds = tableArr
    .map((b) => (b ? b.parent_id : undefined))
    .filter(Boolean)
    .slice(0, 5)
    .join(",");

  console.log(
    `[table] ids=${tableArr.length} filtered=${tableData.length} collection=${collectionValue.id} sampleParentIds=${parentIds}`
  );

  type Row = { id: string; [key: string]: RowContentType };

  const rows: Row[] = [];

  for (const td of tableData) {
    let row: Row = { id: td.id };

    for (const key of collectionColKeys) {
      const val = td.properties[key];
      if (val) {
        const schema = collectionRows[key];
        row[schema.name] = raw
          ? val
          : getNotionValue(val, schema.type, { value: td } as any);
        if (schema.type === "person" && row[schema.name]) {
          const users = await fetchNotionUsers(row[schema.name] as string[]);
          row[schema.name] = users as any;
        }
      }
    }
    rows.push(row);
  }

  return { rows, schema: collectionRows };
};

export async function tableRoute(req: HandlerRequest) {
  const pageId = parsePageId(req.params.pageId);
  const page = await fetchPageById(pageId!, req.notionToken);

  if (!page.recordMap.collection)
    return createResponse(
      JSON.stringify({ error: "No table found on Notion page: " + pageId }),
      {},
      401
    );

  const collection = getRecordValue<CollectionType>(
    Object.keys(page.recordMap.collection).map(
    (k) => page.recordMap.collection[k]
    )[0]
  );

  const collectionView = getRecordValue<{
    value: { id: CollectionType["value"]["id"] };
  }>(
    Object.keys(page.recordMap.collection_view).map(
    (k) => page.recordMap.collection_view[k]
    )[0]
  );

  const blockData = getRecordValue<BlockType>(page.recordMap.block[pageId!]) as any;
  const collectionId = (collection as any)?.id || (collection as any)?.value?.id;
  const collectionViewId =
    (collectionView as any)?.id || (collectionView as any)?.value?.id;

  console.log(
    `[tableRoute] page=${pageId} collection=${collectionId} view=${collectionViewId}`
  );

  if (!collection || !collectionView || !collectionId || !collectionViewId) {
    return createResponse(
      JSON.stringify({
        error: "Failed to resolve collection or collection view",
        pageId,
      }),
      {},
      500
    );
  }

  const { rows } = await getTableData(
    collection,
    collectionViewId as string,
    req.notionToken,
    blockData

  );

  return createResponse(rows);
}
