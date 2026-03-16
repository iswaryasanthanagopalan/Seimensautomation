import * as OTPAuth from 'otpauth';

export class LoginPage {
  constructor(page) {
    this.page = page;
    this.emailInput = page.getByRole('textbox', { name: 'Email address' });
    this.continueButton = page.getByRole('button', { name: 'Continue' });
    this.passwordInput = page.getByRole('textbox', { name: 'Password' });
    this.loginButton = page.getByRole('button', { name: 'Log in' });
    this.otpInput = page.getByRole('textbox', { name: 'Enter your one-time code' });
    this.loginLink = page.getByRole('link', { name: 'Login with SiemensID' });
    this.invalidOtpMessage = page.getByText('The code you entered is invalid');
    this.leftNavToggle = page.getByRole('button', { name: 'Toggle Left Navigation' }).first();
    this.menuButton = page.getByRole('button', { name: 'MENU' }).first();
    this.appHeader = page.getByRole('link', { name: /Generic Workflow Self-Service/i });
  }

  async open(url) {
    await this.page.goto(url);
  }

  async signIn(email, password) {
    await this.loginLink.click();
    await this.emailInput.fill(email);
    await this.continueButton.click();
    await this.passwordInput.click();
    await this.passwordInput.fill(password);
    await this.loginButton.click();
  }

  isAppLoaded = async () => {
    if (await this.leftNavToggle.isVisible({ timeout: 2500 }).catch(() => false)) return true;
    if (await this.menuButton.isVisible({ timeout: 2500 }).catch(() => false)) return true;
    if (await this.appHeader.isVisible({ timeout: 2500 }).catch(() => false)) return true;
    return this.page.url().includes('siemens-q.pegacloud.com/prweb');
  };

  buildOtpCandidates(totp) {
    const now = Date.now();
    const offsets = [-60000, -30000, 0, 30000, 60000];
    const tokens = offsets.map((offset) => totp.generate({ timestamp: now + offset }));
    return [...new Set(tokens)];
  }

  async completeOtpLogin(totpSecret) {
    const totp = new OTPAuth.TOTP({
      issuer: 'Siemens%20IDE',
      label: 'MyTOTP',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: totpSecret,
    });

    await Promise.race([
      this.otpInput.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {}),
      this.appHeader.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {}),
      this.leftNavToggle.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {}),
    ]);

    let isLoggedIn = false;

    for (let attempt = 0; attempt < 6; attempt++) {
      if (await this.isAppLoaded()) {
        isLoggedIn = true;
        break;
      }

      const otpVisible = await this.otpInput.isVisible({ timeout: 1500 }).catch(() => false);
      if (!otpVisible) {
        if (await this.isAppLoaded()) {
          isLoggedIn = true;
          break;
        }
        await this.page.waitForTimeout(1500);
        continue;
      }

      const candidates = this.buildOtpCandidates(totp);
      for (const token of candidates) {
        await this.otpInput.click();
        await this.otpInput.fill(token);
        await this.continueButton.click();

        await this.page.waitForTimeout(1200);
        if (await this.isAppLoaded()) {
          isLoggedIn = true;
          break;
        }

        const invalidShown = await this.invalidOtpMessage.isVisible({ timeout: 1200 }).catch(() => false);
        if (!invalidShown && (await this.isAppLoaded())) {
          isLoggedIn = true;
          break;
        }

        if (!invalidShown) {
          await this.page.waitForTimeout(1500);
          if (await this.isAppLoaded()) {
            isLoggedIn = true;
            break;
          }
        }
      }

      if (isLoggedIn) break;

      const seconds = Math.floor(Date.now() / 1000);
      const waitMs = (30 - (seconds % 30) + 1) * 1000;
      await this.page.waitForTimeout(waitMs);
    }

    if (!isLoggedIn) {
      throw new Error('OTP verification failed after retries');
    }
  }
}
