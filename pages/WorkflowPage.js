import { expect } from '@playwright/test';

export class WorkflowPage {
  constructor(page) {
    this.page = page;
    this.iframeLocator = page.locator('iframe[name="PegaGadget1Ifr"]');
  }

  log(message) {
    console.log(`[WorkflowPage] ${message}`);
  }

  getMissingRequiredFields(data, requiredFields) {
    return requiredFields.filter((fieldName) => {
      const value = data?.[fieldName];
      return value === undefined || value === null || String(value).trim() === '';
    });
  }

  validateWorkflowInputData(data) {
    const requiredFields = [
      'itemNo',
      'index',
      'articleTitle',
      'specification',
      'deviationDescription',
      'partsChecked',
      'failureRate',
      'causeKnown',
      'rootCause',
      'correctiveActionDefined',
      'enterAssignee',
      'quantity',
      'dateButtonName',
      'changeNumber',
      'additionalNumber',
      'correctiveMeasures',
      'affectedCustomer',
      'causingProcess',
      'additionalText',
    ];

    const missingFields = this.getMissingRequiredFields(data, requiredFields);
    if (missingFields.length) {
      throw new Error(`Missing required workflow fields: ${missingFields.join(', ')}`);
    }

    this.log(`Validated workflow input data for item ${data.itemNo}, index ${data.index}`);
  }

  validateParticipantsAndNotificationData(data) {
    const requiredFields = ['notification'];
    const missingTopLevel = this.getMissingRequiredFields(data, requiredFields);
    if (missingTopLevel.length) {
      throw new Error(`Missing required workflow sections: ${missingTopLevel.join(', ')}`);
    }

    const notificationRequired = ['userContains', 'email'];
    const missingNotification = this.getMissingRequiredFields(data.notification, notificationRequired);
    if (missingNotification.length) {
      throw new Error(`Missing required notification fields: ${missingNotification.join(', ')}`);
    }

    this.log(`Validated participant/notification data for user contains "${data.notification.userContains}"`);
  }

  async pickEmail(frameHandle, selector, searchText, email) {
    const row = frameHandle.locator(selector).first();
    await row.waitFor({ state: 'visible', timeout: 15000 });

    const editTrigger = row
      .locator('a:has-text("Click to enter Participant name"), [data-test-id="20151130155332032025152"]')
      .first();
    if (await editTrigger.count()) {
      await editTrigger.click().catch(() => {});
    }

    const searchInput = row.locator('input:not([tabindex="-1"])').first();
    const hasSearchInput = await searchInput
      .waitFor({ state: 'visible', timeout: 4000 })
      .then(() => true)
      .catch(() => false);

    if (hasSearchInput) {
      await searchInput.fill(searchText);

      const exactEmail = frameHandle.getByText(email, { exact: true });
      const selected = await exactEmail
        .waitFor({ state: 'visible', timeout: 4000 })
        .then(() => true)
        .catch(() => false);

      if (selected) {
        await exactEmail.click();
        return;
      }

      await searchInput.press('Enter').catch(() => {});
      return;
    }

    const select = row.locator('select').first();
    if (await select.count()) {
      const options = await select.locator('option').allTextContents();
      const matched = options.find((value) => {
        const optionText = value.trim().toLowerCase();
        return optionText.includes(searchText.toLowerCase()) || optionText.includes(email.toLowerCase());
      });

      if (matched) {
        await select.selectOption({ label: matched.trim() });
        return;
      }
    }

    const combo = row.getByRole('combobox').first();
    if (await combo.count()) {
      await combo.click().catch(() => {});
      await combo.fill(searchText).catch(() => {});
      await combo.press('Enter').catch(() => {});
      return;
    }

    throw new Error(`Unable to set participant for selector: ${selector}`);
  }

  async assignFirstValidUser(frameHandle, rowSelector, preferredText = '') {
    const select = frameHandle
      .locator(`${rowSelector} select, ${rowSelector} [data-test-id="20181028165634065024497"]`)
      .first();
    if (!(await select.count())) {
      return false;
    }

    const options = await select.locator('option').allTextContents();
    const cleaned = options.map((item) => item.trim());
    const preferred = preferredText.toLowerCase();

    const preferredMatch = cleaned.find(
      (value) => value.toLowerCase().includes(preferred) && !value.toLowerCase().includes('please select')
    );
    if (preferred && preferredMatch) {
      await select.selectOption({ label: preferredMatch });
      return true;
    }

    const firstValid = cleaned.find((value) => {
      const text = value.toLowerCase();
      return text && !text.includes('please select') && !text.includes('<user not specified>') && !text.includes('no value');
    });

    if (firstValid) {
      await select.selectOption({ label: firstValid });
      return true;
    }

    return false;
  }

  async fillAndCommitTextField(locator, value, fieldName) {
    await locator.waitFor({ state: 'visible', timeout: 15000 });

    for (let attempt = 0; attempt < 3; attempt++) {
      await locator.click();
      await locator.press('Control+A').catch(() => {});
      await locator.fill('');
      await locator.fill(value);
      await locator.press('Tab').catch(() => {});

      const currentValue = await locator.inputValue().catch(() => '');
      if (currentValue.trim() === value) {
        return;
      }

      await locator.evaluate((el, val) => {
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.blur();
        }
      }, value);

      const updatedValue = await locator.inputValue().catch(() => '');
      if (updatedValue.trim() === value) {
        return;
      }

      await locator.page().waitForTimeout(300);
    }

    throw new Error(`${fieldName} was not persisted after multiple attempts`);
  }

  async fillAssigneeField(frameHandle, assigneeValue) {
    const normalizedAssignee = String(assigneeValue ?? '').trim();
    const searchToken = normalizedAssignee.includes('/')
      ? normalizedAssignee.split('/')[0].trim()
      : normalizedAssignee;

    const candidates = [
      frameHandle.getByRole('textbox', { name: /enter assignee/i }).first(),
      frameHandle.getByRole('textbox', { name: /lastname, firstname, department\s*\/\s*gid\s*\/\s*e-mail/i }).first(),
      frameHandle
        .locator('input[placeholder*="Lastname, Firstname, Department / GID / E-Mail" i], input[placeholder*="GID" i]')
        .first(),
    ];

    for (const candidate of candidates) {
      const visible = await candidate
        .waitFor({ state: 'visible', timeout: 3000 })
        .then(() => true)
        .catch(() => false);

      if (!visible) {
        continue;
      }

      await candidate.click();
      await candidate.fill('');
      await candidate.fill(searchToken || normalizedAssignee);

      // Pega assignee fields are often typeaheads; commit by selecting suggestion or keyboard fallback.
      const suggestion = frameHandle
        .locator('[role="option"], li, [data-test-id*="autocomplete" i], [data-test-id*="suggest" i]')
        .filter({ hasText: searchToken || normalizedAssignee })
        .first();

      const clickedSuggestion = await suggestion
        .waitFor({ state: 'visible', timeout: 2000 })
        .then(async () => {
          await suggestion.click();
          return true;
        })
        .catch(() => false);

      if (!clickedSuggestion) {
        await candidate.press('ArrowDown').catch(() => {});
        await candidate.press('Enter').catch(() => {});
      }

      await candidate.press('Tab').catch(() => {});
      return true;
    }

    return false;
  }

  formatExcelSerialDate(serialValue) {
    const serial = Number(serialValue);
    if (!Number.isFinite(serial) || serial <= 0) {
      return '';
    }

    // Excel stores dates as days since 1899-12-30.
    const excelEpochUtc = Date.UTC(1899, 11, 30);
    const dateUtc = new Date(excelEpochUtc + Math.round(serial) * 24 * 60 * 60 * 1000);

    const year = dateUtc.getUTCFullYear();
    const month = String(dateUtc.getUTCMonth() + 1).padStart(2, '0');
    const day = String(dateUtc.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  resolveDateValue(rawValue) {
    const value = String(rawValue ?? '').trim();
    if (!value) {
      throw new Error('Date value is missing. Provide dateButtonName in Excel for the test row.');
    }

    const numeric = Number(value);
    if (Number.isFinite(numeric) && /^\d+(\.\d+)?$/.test(value) && numeric > 20000) {
      return this.formatExcelSerialDate(numeric);
    }

    return value;
  }

  getDateInputCandidates(resolvedDate) {
    const value = String(resolvedDate ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return [value];
    }

    const [year, month, day] = value.split('-');
    const uiDate = `${month}/${day}/${year}`;
    return [value, uiDate];
  }

  isRecoverableFrameError(error) {
    const message = String(error?.message ?? '').toLowerCase();
    return (
      message.includes('target page, context or browser has been closed')
      || message.includes('execution context was destroyed')
      || message.includes('frame was detached')
      || message.includes('has been closed')
    );
  }

  async setWorkflowDate(frameHandle, rawDateValue, retryCount = 0) {
    try {
      const dateField = frameHandle.locator('[data-test-id="20200701144756084279306-DatePicker"]');
      await dateField.waitFor({ state: 'visible', timeout: 10000 });

      const resolvedDate = this.resolveDateValue(rawDateValue);
      const dateCandidates = this.getDateInputCandidates(resolvedDate);

      const fillByTyping = async (inputLocator) => {
        if (!(await inputLocator.count())) {
          return false;
        }

        for (const candidate of dateCandidates) {
          const updated = await this.fillAndCommitTextField(inputLocator, candidate, 'Workflow date')
            .then(() => true)
            .catch(() => false);

          if (updated) {
            return true;
          }
        }

        return false;
      };

      const inlineInput = dateField.locator('input, textarea').first();
      if (await fillByTyping(inlineInput)) {
        return frameHandle;
      }

      const inlineTextbox = dateField.getByRole('textbox').first();
      if (await fillByTyping(inlineTextbox)) {
        return frameHandle;
      }

      await dateField.click();

      const activeInput = frameHandle.locator(':focus').first();
      if (await fillByTyping(activeInput)) {
        return frameHandle;
      }

      const buttonLabel = resolvedDate.includes('-')
        ? String(Number(resolvedDate.slice(-2)))
        : String(Number(resolvedDate));

      if (buttonLabel && buttonLabel !== 'NaN') {
        const dayButton = frameHandle.getByRole('button', { name: buttonLabel }).first();
        const isDayVisible = await dayButton
          .waitFor({ state: 'visible', timeout: 5000 })
          .then(() => true)
          .catch(() => false);

        if (isDayVisible) {
          await dayButton.click();
          return frameHandle;
        }
      }

      throw new Error(`Unable to set workflow date using value "${rawDateValue}" (resolved as "${resolvedDate}").`);
    } catch (error) {
      if (retryCount < 1 && this.isRecoverableFrameError(error)) {
        const refreshedFrame = await this.getFrame();
        return this.setWorkflowDate(refreshedFrame, rawDateValue, retryCount + 1);
      }

      throw error;
    }
  }

  async selectYesNoOption(locator, rawValue, fieldName) {
    const normalizedValue = String(rawValue ?? '').trim().toLowerCase();
    if (!normalizedValue) {
      throw new Error(`${fieldName} is empty. Provide Yes or No in Excel.`);
    }

    const canonical = normalizedValue === 'y' || normalizedValue === 'yes' || normalizedValue === 'true' ? 'Yes' :
      normalizedValue === 'n' || normalizedValue === 'no' || normalizedValue === 'false' ? 'No' :
      String(rawValue).trim();

    const strategies = [
      async () => locator.selectOption({ label: canonical }),
      async () => locator.selectOption({ value: canonical }),
      async () => locator.selectOption(canonical),
      async () => locator.selectOption({ label: new RegExp(`^${canonical}$`, 'i') }),
    ];

    for (const attempt of strategies) {
      const applied = await attempt()
        .then(() => true)
        .catch(() => false);
      if (applied) {
        return;
      }
    }

    throw new Error(`Unable to select "${rawValue}" for ${fieldName}. Check dropdown values in UI.`);
  }

  async openNewWorkflowMenu() {
    const leftNavToggle = this.page.getByRole('button', { name: 'Toggle Left Navigation' }).first();
    if (await leftNavToggle.isVisible({ timeout: 5000 }).catch(() => false)) {
      await leftNavToggle.click();
    } else {
      await this.page.getByRole('button', { name: 'MENU' }).first().click();
    }
    await this.page.waitForTimeout(2000);

    await this.page.evaluate(() => {
      const newElements = document.querySelectorAll('[data-click]');
      for (const el of newElements) {
        if (el.textContent && el.textContent.includes('New')) {
          el.click();
          break;
        }
      }
    });
    await this.page.waitForTimeout(1000);

    await this.page.evaluate(() => {
      const menuElements = document.querySelectorAll('[data-click]');
      for (const el of menuElements) {
        if (el.textContent && el.textContent.includes('Start Workflow')) {
          el.click();
          break;
        }
      }
    });
    await this.page.waitForTimeout(1500);
  }

  async getFrame() {
    await this.iframeLocator.waitFor({ state: 'attached', timeout: 20000 });
    await this.page.waitForLoadState('networkidle');
    await this.page.waitForTimeout(3000);

    const frameHandle = await this.iframeLocator.contentFrame();
    if (!frameHandle) {
      throw new Error('Failed to get iframe content frame');
    }
    return frameHandle;
  }

  async startWorkflow(frameHandle, flowType, workflowType) {
    const selectField = frameHandle.locator('[data-test-id="20150901090134014230100"]');
    await selectField.waitFor({ state: 'visible', timeout: 10000 });
    await this.page.waitForTimeout(500);

    await selectField.selectOption(flowType);
    await frameHandle.locator('[data-test-id="20150901090134014631857"]').selectOption(workflowType);
    await frameHandle.getByRole('button', { name: 'Start Workflow' }).click();

    // Starting the workflow can refresh iframe content; wait for the first form field inside the iframe.
    const itemNoCombo = frameHandle.getByRole('combobox', { name: 'Item No.' });
    const becameVisible = await itemNoCombo
      .waitFor({ state: 'visible', timeout: 15000 })
      .then(() => true)
      .catch(() => false);

    if (becameVisible) {
      return frameHandle;
    }

    // If iframe content reloaded, reacquire the frame and wait for the same field again.
    const refreshedFrame = await this.getFrame();
    await refreshedFrame.getByRole('combobox', { name: 'Item No.' }).waitFor({ state: 'visible', timeout: 15000 });
    return refreshedFrame;
  }

  async fillWorkflowForm(frameHandle, data) {
    this.validateWorkflowInputData(data);
    this.log('Starting Work Details form fill');

    const itemNoCombo = frameHandle.getByRole('combobox', { name: 'Item No.' });
    await itemNoCombo.waitFor({ state: 'visible', timeout: 10000 });
    await this.page.waitForTimeout(500);
    await itemNoCombo.click();
    await itemNoCombo.fill(data.itemNo);

    const indexCombo = frameHandle.getByRole('textbox', { name: 'Index' });
    await this.fillAndCommitTextField(indexCombo, data.index, 'Index');

    //const revisionField = frameHandle.locator('[data-test-id="202509121822470772900"]');
    //await revisionField.waitFor({ state: 'visible', timeout: 10000 });
    //await revisionField.fill(data.revision);

    await frameHandle.getByRole('combobox', { name: 'Article title' }).fill(data.articleTitle);
    await frameHandle.getByRole('textbox', { name: 'Specification / Target state' }).fill(data.specification);
    await frameHandle.getByRole('textbox', { name: 'Description of the deviation' }).fill(data.deviationDescription);
    await frameHandle.getByRole('textbox', { name: 'Number of parts checked' }).fill(data.partsChecked);
    await frameHandle.getByRole('textbox', { name: 'Failure rate' }).fill(data.failureRate);
    await frameHandle.getByLabel('Is the cause known?').selectOption(data.causeKnown);
    await frameHandle.locator('[data-test-id="20250912183208098574"]').fill(data.rootCause);
    //corrective action defined
    await this.selectYesNoOption(
      frameHandle.getByLabel('Corrective action defined?'),
      data.correctiveActionDefined,
      'Corrective action defined?'
    );

    // Give the form time to react to the corrective action selection (field may show/hide).
    await this.page.waitForTimeout(800);

    const assigneeFilled = await this.fillAssigneeField(frameHandle, data.enterAssignee);
    if (!assigneeFilled) {
      this.log(`Enter Assignee field not found for correctiveActionDefined="${data.correctiveActionDefined}" — field may be hidden for this selection, skipping.`);
    }

    await frameHandle.getByRole('textbox', { name: 'Quantity' }).fill(data.quantity);

    frameHandle = await this.setWorkflowDate(frameHandle, data.dateButtonName);
    this.log(`Date set successfully from value "${data.dateButtonName}"`);

    await frameHandle.getByRole('textbox', { name: 'Change number' }).fill(data.changeNumber);
    await frameHandle.locator('[data-test-id="20250912182551039074"]').fill(data.additionalNumber);
    await frameHandle.getByRole('textbox', { name: '3D – Corrective measures' }).fill(data.correctiveMeasures);
    await frameHandle.getByRole('textbox', { name: 'Affected customer and / or' }).fill(data.affectedCustomer);
    await frameHandle.getByLabel('Causing process', { exact: true }).selectOption(data.causingProcess);
    await frameHandle.locator('[data-test-id="202509111642060978444"]').fill(data.additionalText);

    const nextCandidate = frameHandle.locator('[data-test-id="20150908171228012736690"]').first();
    await nextCandidate.waitFor({ state: 'visible', timeout: 10000 });
    await nextCandidate.click();

    const assigneeError = frameHandle.getByText(/Corrective Action Assignee cannot be blank/i).first();
    if (await assigneeError.isVisible({ timeout: 2000 }).catch(() => false)) {
      this.log('Corrective Action Assignee validation shown; retrying assignee selection');
      const retried = await this.fillAssigneeField(frameHandle, data.enterAssignee || data.roles?.r1l1?.search || data.notification?.userContains || '');
      if (retried) {
        await nextCandidate.click();
      }
    }

    this.log('Completed Work Details form and moved to next step');
  }

  async fillParticipantsAndNotifications(frameHandle, data) {
    this.validateParticipantsAndNotificationData(data);
    this.log('Starting Contact Persons and Notifications steps');

    await this.pickEmail(frameHandle, '[data-test-id="201909111935010721260-R1-L1R1"]', data.roles.r1l1.search, data.roles.r1l1.email);
    await this.pickEmail(frameHandle, '[data-test-id="201909111935010721260-R1-L1R2"]', data.roles.r1l2.search, data.roles.r1l2.email);
    await this.pickEmail(frameHandle, '[data-test-id="201909111935010721260-R1-L1R3"]', data.roles.r1l3.search, data.roles.r1l3.email);
    await this.pickEmail(frameHandle, '[data-test-id="201909111935010721260-R1-L1R4"]', data.roles.r1l4.search, data.roles.r1l4.email);

    await this.assignFirstValidUser(frameHandle, '[data-test-id="201909111935010721260-R1-L1R4"]', data.roles.r1l4Preferred);

    await this.pickEmail(frameHandle, '[data-test-id="201909111935010721260-R2-L1R1"]', data.roles.r2l1.search, data.roles.r2l1.email);
    await this.assignFirstValidUser(frameHandle, '[data-test-id="201909111935010721260-R2-L1R1"]', data.roles.r2l1Preferred);

    const nextButton = frameHandle.getByRole('button', { name: 'Next' });
    await nextButton.waitFor({ state: 'visible', timeout: 10000 });
    await nextButton.click();
    await this.page.waitForTimeout(1500);

    const validationError = frameHandle.getByText(/Please specify a valid user for Role/i).first();
    if (await validationError.isVisible({ timeout: 2000 }).catch(() => false)) {
      await this.assignFirstValidUser(frameHandle, '[data-test-id="201909111935010721260-R1-L1R4"]', data.roles.r1l4Preferred);
      await this.assignFirstValidUser(frameHandle, '[data-test-id="201909111935010721260-R2-L1R1"]', data.roles.r2l1Preferred);
      await nextButton.click();
      await this.page.waitForTimeout(1500);
    }

    const notificationsLink = frameHandle.getByRole('link', { name: /Notifications/i }).first();
    await expect(notificationsLink).toBeVisible({ timeout: 10000 });
    this.log('Reached Notifications step');

    const addUserLink = frameHandle.getByRole('link', { name: 'Add user' }).first();
    await addUserLink.waitFor({ state: 'visible', timeout: 10000 });
    await addUserLink.click();
    await this.page.waitForTimeout(800);

    const step3UserSelect = frameHandle.locator('select').filter({ hasText: data.notification.userContains }).first();
    if (await step3UserSelect.count()) {
      await step3UserSelect.selectOption({ label: new RegExp(data.notification.userContains, 'i') });
    } else {
      const step3UserInput = frameHandle.getByRole('combobox', { name: /user|full name|participant|operator/i }).first();
      if (await step3UserInput.count()) {
        await step3UserInput.click();
        await step3UserInput.fill(data.notification.userContains);
        const userOption = frameHandle.getByText(new RegExp(data.notification.userContains, 'i')).first();
        if (await userOption.isVisible({ timeout: 3000 }).catch(() => false)) {
          await userOption.click();
        } else {
          await step3UserInput.press('Enter').catch(() => {});
        }
      }
    }

    const addUserEmailLink = frameHandle.getByRole('link', { name: 'Add User Email' }).first();
    await addUserEmailLink.waitFor({ state: 'visible', timeout: 10000 });
    await addUserEmailLink.click();
    await this.page.waitForTimeout(800);

    const step3EmailField = frameHandle.getByRole('textbox', { name: /email/i }).first();
    if (await step3EmailField.count()) {
      await step3EmailField.fill(data.notification.email);
      await step3EmailField.press('Enter').catch(() => {});
    } else {
      const fallbackEmailField = frameHandle.locator('input[type="email"], input[name*="email" i], input[id*="email" i]').first();
      await fallbackEmailField.waitFor({ state: 'visible', timeout: 10000 });
      await fallbackEmailField.fill(data.notification.email);
      await fallbackEmailField.press('Enter').catch(() => {});
    }

    await nextButton.click();
    await this.page.waitForTimeout(1500);

    const submitButton = frameHandle
      .locator('button:has-text("Submit Workflow"), button:has-text("Submit workflow"), [role="button"]:has-text("Submit Workflow")')
      .first();
    await submitButton.waitFor({ state: 'visible', timeout: 10000 });
    await submitButton.click();
    this.log('Workflow submitted successfully');
  }
}
