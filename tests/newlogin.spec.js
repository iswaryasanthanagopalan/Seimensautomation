import { test } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage.js';
import { WorkflowPage } from '../pages/WorkflowPage.js';

const { getExcelData } = require('../data/excelReader');

const normalize = (value) => (value == null ? '' : String(value));

const firstNonEmpty = (...values) => values.map(normalize).find((value) => value) || '';

const WORKBOOK_PATH = './data/workflowdata.xlsx';
const WORKFLOW_SHEET = 'Sheet1';
const LOGIN_SHEETS = ['Login', 'Sheet2', 'Credentials', 'Logins'];

const requireExcelField = (row, fieldName, testName) => {
  const value = normalize(row[fieldName]);
  if (!value) {
    throw new Error(
      `Missing required Excel column "${fieldName}" for test row "${testName || 'Unnamed'}" in data/workflowdata.xlsx (Sheet1).`
    );
  }
  return value;
};

const requireCredential = (row, testName, excelFields, envFields, label) => {
  const excelValue = firstNonEmpty(...excelFields.map((field) => row[field]));
  if (excelValue) {
    return excelValue;
  }

  const envValue = firstNonEmpty(...envFields.map((field) => process.env[field]));
  if (envValue) {
    return envValue;
  }

  throw new Error(
    `Missing required credential "${label}" for test row "${testName || 'Unnamed'}". ` +
      `Add one of Excel columns [${excelFields.join(', ')}] in ${WORKBOOK_PATH} (${WORKFLOW_SHEET} or one of ${LOGIN_SHEETS.join(', ')}) ` +
      `or set one of environment variables [${envFields.join(', ')}].`
  );
};

const getOptionalSheetData = (filePath, sheetName) => {
  try {
    return getExcelData(filePath, sheetName);
  } catch (error) {
    const message = String(error?.message ?? '');
    if (message.includes(`Sheet "${sheetName}" not found`)) {
      return [];
    }
    throw error;
  }
};

const getLoginRows = (filePath) => {
  for (const sheetName of LOGIN_SHEETS) {
    const rows = getOptionalSheetData(filePath, sheetName);
    if (rows.length) {
      return rows;
    }
  }
  return [];
};

const getLoginLookupKey = (row) => firstNonEmpty(row.loginKey, row.loginProfile, row.name);

const findLoginRowForWorkflow = (workflowRow, loginRows) => {
  if (!loginRows.length) {
    return null;
  }

  const key = getLoginLookupKey(workflowRow);
  if (key) {
    const match = loginRows.find((loginRow) => getLoginLookupKey(loginRow).toLowerCase() === key.toLowerCase());
    if (match) {
      return match;
    }
  }

  if (loginRows.length === 1) {
    return loginRows[0];
  }

  return null;
};

const toWorkflowData = (row, loginRow) => {
  const credentialSource = { ...row, ...(loginRow || {}) };

  return ({
  name: normalize(row.name),
  url: normalize(row.url),
  credentials: {
    email: requireCredential(
      credentialSource,
      normalize(row.name),
      ['loginEmail', 'email', 'login_email', 'Login Email', 'login email'],
      ['LOGIN_EMAIL', 'SIEMENS_LOGIN_EMAIL'],
      'login email'
    ),
    password: requireCredential(
      credentialSource,
      normalize(row.name),
      ['loginPassword', 'password', 'login_password', 'Login Password', 'login password'],
      ['LOGIN_PASSWORD', 'SIEMENS_LOGIN_PASSWORD'],
      'login password'
    ),
    totpSecret: requireCredential(
      credentialSource,
      normalize(row.name),
      ['totpSecret', 'otpSecret', 'totp_secret', 'TOTP Secret', 'totp secret'],
      ['TOTP_SECRET', 'SIEMENS_TOTP_SECRET'],
      'TOTP secret'
    ),
  },
  flowType: normalize(row.flowType),
  workflowType: normalize(row.workflowType),
  itemNo: normalize(row.itemNo),
  index: normalize(row.index),
  articleTitle: normalize(row.articleTitle),
  specification: normalize(row.specification),
  deviationDescription: normalize(row.deviationDescription),
  partsChecked: normalize(row.partsChecked),
  failureRate: normalize(row.failureRate),
  causeKnown: normalize(row.causeKnown),
  rootCause: normalize(row.rootCause),
  correctiveActionDefined: normalize(row.correctiveActionDefined),
  enterAssignee: normalize(row.enterAssignee || row['Enter Assignee'] || row.enter_assignee),
  quantity: normalize(row.quantity),
  dateButtonName: normalize(row.dateButtonName),
  changeNumber: normalize(row.changeNumber),
  additionalNumber: normalize(row.additionalNumber),
  correctiveMeasures: normalize(row.correctiveMeasures),
  affectedCustomer: normalize(row.affectedCustomer),
  causingProcess: normalize(row.causingProcess),
  additionalText: normalize(row.additionalText),
  roles: {
    r1l1: { search: normalize(row.r1l1_search), email: normalize(row.r1l1_email) },
    r1l2: { search: normalize(row.r1l2_search), email: normalize(row.r1l2_email) },
    r1l3: { search: normalize(row.r1l3_search), email: normalize(row.r1l3_email) },
    r1l4: { search: normalize(row.r1l4_search), email: normalize(row.r1l4_email) },
    r1l4Preferred: normalize(row.r1l4Preferred),
    r2l1: { search: normalize(row.r2l1_search), email: normalize(row.r2l1_email) },
    r2l1Preferred: normalize(row.r2l1Preferred),
  },
  notification: {
    userContains: normalize(row.notification_userContains),
    email: normalize(row.notification_email),
  },
  });
};
// Data-driven workflow tests start here.
// Each row in Sheet1 becomes one Playwright test, for example:
// - correctiveActionDefined = No  -> Workflow: special-release-approval [Corrective action: No]
// - correctiveActionDefined = Yes -> Workflow: special-release-approval-yes [Corrective action: Yes]
const workflowRows = getExcelData(WORKBOOK_PATH, WORKFLOW_SHEET);
const loginRows = getLoginRows(WORKBOOK_PATH);

for (const row of workflowRows) {
  const rowName = normalize(row.name) || 'Unnamed';
  const correctiveActionScenario = normalize(row.correctiveActionDefined);
  const scenarioSuffix = correctiveActionScenario ? ` [Corrective action: ${correctiveActionScenario}]` : '';
  const loginRow = findLoginRowForWorkflow(row, loginRows);

  if (loginRows.length > 1 && !loginRow) {
    const lookupKey = getLoginLookupKey(row);
    throw new Error(
      `Login row not found for workflow row "${rowName}" using key "${lookupKey || '(empty)'}". ` +
      `Add matching value in columns [loginKey, loginProfile, or name].`
    );
  }

  // This is the generated test case for the current Excel row.
  test(`Workflow: ${rowName}${scenarioSuffix}`, async ({ page }) => {
    test.setTimeout(240000);

    const data = toWorkflowData(row, loginRow);
    data.url = requireExcelField(row, 'url', data.name);

    const loginPage = new LoginPage(page);
    const workflowPage = new WorkflowPage(page);

    await loginPage.open(data.url);
    await loginPage.signIn(data.credentials.email, data.credentials.password);
    await loginPage.completeOtpLogin(data.credentials.totpSecret);

    await workflowPage.openNewWorkflowMenu();
    let frameHandle = await workflowPage.getFrame();
    frameHandle = await workflowPage.startWorkflow(frameHandle, data.flowType, data.workflowType);
    await workflowPage.fillWorkflowForm(frameHandle, data);
    await workflowPage.fillParticipantsAndNotifications(frameHandle, data);
  });
}
