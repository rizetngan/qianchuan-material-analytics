# Configuration

Copy the example files before running the workflow:

~~~powershell
Copy-Item .env.example .env
Copy-Item config/accounts.example.json config/accounts.json
Copy-Item config/account-urls.example.json config/account-urls.json
Copy-Item config/products.example.json config/products.json
~~~

## Environment variables

| Variable | Purpose |
|---|---|
| QIANCHUAN_BASE_URL | Initial platform entry URL |
| QIANCHUAN_ACCOUNTS_FILE | Local credential-key configuration |
| QIANCHUAN_ACCOUNT_URLS_FILE | Local account ID and direct URL registry |
| QIANCHUAN_PRODUCT_CATALOG_FILE | Local product recognition catalog |
| QIANCHUAN_HEADLESS | Run browser headless; default false |
| QIANCHUAN_DATA_DIR | Local runtime data directory |
| QIANCHUAN_REFRESH_DAYS | Default refresh window |
| QIANCHUAN_MAX_ACCOUNTS | Account limit |
| QIANCHUAN_MAX_MATERIALS_PER_ACCOUNT | Material limit per account |
| QIANCHUAN_OCR_PYTHON | Optional Python executable for OCR |

## Account URL registry

config/account-urls.json is an array of account entries:

~~~json
[
  {
    "alias": "Example Account",
    "accountId": "0000000000000000",
    "url": "https://qianchuan.jinritemai.com/dataV2/roi2-material-analysis?aavid=0000000000000000",
    "collectFilters": ["推商品", "推直播"]
  }
]
~~~

The loader verifies HTTPS, the material-analysis path, and the aavid/account ID match before using an entry.

## Product catalog

config/products.json is an array of generic product definitions:

~~~json
[
  {
    "name": "Example Product",
    "series": "Example Series",
    "aliases": ["Example Item", "Demo Product"]
  }
]
~~~

The video script is the primary matching source. The material title is supporting evidence. If two products are equally likely, or the script and title disagree, the result remains reviewable.

## Windows Credential Manager

The usernameCredentialKey and passwordCredentialKey values in config/accounts.json are target names for Windows Generic Credentials. They are references, not passwords.

Set acceptTerms to true only after the user has explicitly approved the agreement flow. Otherwise, the workflow leaves the final login action to the user.
