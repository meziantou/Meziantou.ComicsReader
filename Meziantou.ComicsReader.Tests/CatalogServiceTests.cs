using System.Reflection;
using Meziantou.ComicsReader.CatalogServices;
using Meziantou.Framework;
using Meziantou.Framework.Imaging;
using Meziantou.Framework.Imaging.Formats;
using Microsoft.Extensions.DependencyInjection;

namespace Meziantou.ComicsReader.Tests;

public sealed class CatalogServiceTests
{
    [Fact]
    public async Task EmptyCompleted()
    {
        await using var context = new ComicsReaderTestContext();
        context.AddBook("book1.cbz");
        context.AddBook("book2.cbz");

        await context.RunIndexer();
        var next = await context.CatalogService.GetNextBooksToRead();
        Assert.Empty(next);
    }

    [Fact]
    public async Task CompletedNotInFolder()
    {
        await using var context = new ComicsReaderTestContext();
        context.AddBook("book1.cbz");
        context.AddBook("book2.cbz");

        await context.RunIndexer();
        await context.CatalogService.MarkAsRead(new CatalogItemPath("book1.cbz"));
        var next = await context.CatalogService.GetNextBooksToRead();
        Assert.Empty(next);
    }

    [Fact]
    public async Task SuggestNextInFolder()
    {
        await using var context = new ComicsReaderTestContext();
        context.AddBook("foo/t01.cbz");
        context.AddBook("foo/t02.cbz");
        context.AddBook("bar/t01.cbz");
        context.AddBook("dummy.cbz");

        await context.RunIndexer();
        await context.CatalogService.MarkAsRead(new CatalogItemPath("foo/t01.cbz"));
        var next = await context.CatalogService.GetNextBooksToRead();
        Assert.Equal(["foo/t02.cbz"], next.Select(item => item.Path.Value));
    }

    [Fact]
    public async Task ReloadCatalog()
    {
        await using var context = new ComicsReaderTestContext();
        context.AddBook("book1.cbz");
        context.AddBook("book2.cbz");

        await context.RunIndexer();
        await (Task)typeof(CatalogService).GetMethod("Load", BindingFlags.NonPublic | BindingFlags.Instance)!.Invoke(context.CatalogService, [])!;

        var books = await context.CatalogService.GetBooks();

        Assert.Equal(2, books.Count);
    }

    [Fact]
    public async Task StartupUsesFreshCatalogCache()
    {
        await using var booksFolder = TemporaryDirectory.Create();
        await using var completedFolder = TemporaryDirectory.Create();
        await using var indexFolder = TemporaryDirectory.Create();

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromDays(1),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book1.cbz");
            await context.RunIndexer();
        }

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromDays(1),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book2.cbz");
            await context.RunIndexer();

            var books = await context.CatalogService.GetBooks();

            Assert.Equal(["book1.cbz"], books.Select(item => item.Path.Value));
        }
    }

    [Fact]
    public async Task ManualReindexIgnoresFreshCatalogCache()
    {
        await using var booksFolder = TemporaryDirectory.Create();
        await using var completedFolder = TemporaryDirectory.Create();
        await using var indexFolder = TemporaryDirectory.Create();

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromDays(1),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book1.cbz");
            await context.RunIndexer();
        }

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromDays(1),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book2.cbz");
            await context.RunIndexer();
            await context.CatalogIndexerService.Reindex();

            var books = await context.CatalogService.GetBooks();

            Assert.Equal(["book1.cbz", "book2.cbz"], books.Select(item => item.Path.Value));
        }
    }

    [Fact]
    public async Task StartupSkipDoesNotForceIndexOnNextWakeUp()
    {
        await using var booksFolder = TemporaryDirectory.Create();
        await using var completedFolder = TemporaryDirectory.Create();
        await using var indexFolder = TemporaryDirectory.Create();

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromSeconds(2),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book1.cbz");
            await context.RunIndexer();
        }

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromSeconds(2),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book2.cbz");
            await context.RunIndexer();
            await Task.Delay(TimeSpan.FromMilliseconds(1200), context.CancellationToken);

            var books = await context.CatalogService.GetBooks();

            Assert.Equal(["book1.cbz"], books.Select(item => item.Path.Value));
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task DisableAutomaticRescan(int refreshPeriodSeconds)
    {
        await using var booksFolder = TemporaryDirectory.Create();
        await using var completedFolder = TemporaryDirectory.Create();
        await using var indexFolder = TemporaryDirectory.Create();

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromDays(1),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book1.cbz");
            await context.RunIndexer();
        }

        await using (var context = new ComicsReaderTestContext(
            refreshPeriod: TimeSpan.FromSeconds(refreshPeriodSeconds),
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book2.cbz");
            await context.RunIndexer();
            await Task.Delay(TimeSpan.FromMilliseconds(200), context.CancellationToken);

            var books = await context.CatalogService.GetBooks();

            Assert.Equal(["book1.cbz"], books.Select(item => item.Path.Value));
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task DisableAutomaticRescanWithoutPersistedCatalogDoesNotIndex(int refreshPeriodSeconds)
    {
        await using var context = new ComicsReaderTestContext(refreshPeriod: TimeSpan.FromSeconds(refreshPeriodSeconds));
        context.AddBook("book1.cbz");

        await context.RunIndexer();

        var books = await context.CatalogService.GetBooks();

        Assert.Empty(books);
    }

    [Fact]
    public async Task MarkAsReadPersistsCatalogSoBookDoesNotReappearAfterRestart()
    {
        await using var booksFolder = TemporaryDirectory.Create();
        await using var completedFolder = TemporaryDirectory.Create();
        await using var indexFolder = TemporaryDirectory.Create();

        await using (var context = new ComicsReaderTestContext(
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            context.AddBook("book1.cbz");
            await context.RunIndexer();
            await context.CatalogService.MarkAsRead(new CatalogItemPath("book1.cbz"));
        }

        // Simulate server restart: create a new context with the same paths
        await using (var context = new ComicsReaderTestContext(
            booksPath: booksFolder.FullPath,
            booksCompletedPath: completedFolder.FullPath,
            indexPath: indexFolder.FullPath))
        {
            await context.RunIndexer();

            var books = await context.CatalogService.GetBooks();

            Assert.Empty(books);
        }
    }

    [Fact]
    public async Task GetPageData()
    {
        await using var context = new ComicsReaderTestContext();
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.RunIndexer();
        for (var i = 0; i < 2; i++)
        {
            var (url, data) = await context.GetPageData(bookPath, page: i);
            Assert.NotEmpty(data);
            Assert.Equal($"/api/v1/books/{Uri.EscapeDataString(bookPath)}/pages/{i}", url);
        }
    }

    [Fact]
    public async Task GetPageDataWithValidToken()
    {
        const string Token = "test-secret-token";
        await using var context = new ComicsReaderTestContext(authToken: Token);
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.RunIndexer();

        // Test with valid token
        context.SetAuthToken(Token);
        var (url, data) = await context.GetPageData(bookPath, page: 0);
        Assert.NotEmpty(data);
        Assert.Equal($"/api/v1/books/{Uri.EscapeDataString(bookPath)}/pages/0", url);
    }

    [Fact]
    public async Task GetPageDataWithInvalidTokenShouldFail()
    {
        const string Token = "test-secret-token";
        await using var context = new ComicsReaderTestContext(authToken: Token);
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.RunIndexer();

        // Test with invalid token should throw
        context.SetAuthToken("wrong-token");
        await Assert.ThrowsAsync<HttpRequestException>(async () =>
        {
            await context.GetPageData(bookPath, page: 0);
        });
    }

    [Fact]
    public async Task GetPageDataWithoutTokenWhenRequiredShouldFail()
    {
        const string Token = "test-secret-token";
        await using var context = new ComicsReaderTestContext(authToken: Token);
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.RunIndexer();

        // Test without token when required should throw
        context.SetAuthToken(null);
        await Assert.ThrowsAsync<HttpRequestException>(async () =>
        {
            await context.GetPageData(bookPath, page: 0);
        });
    }

    [Fact]
    public async Task GetPageDataWithoutTokenWhenNotRequiredShouldSucceed()
    {
        // No token configured in settings
        await using var context = new ComicsReaderTestContext(authToken: null);
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.RunIndexer();

        // Test without token when not required should succeed
        var (url, data) = await context.GetPageData(bookPath, page: 0);
        Assert.NotEmpty(data);
        Assert.Equal($"/api/v1/books/{Uri.EscapeDataString(bookPath)}/pages/0", url);
    }

    [Fact]
    public async Task ReindexSynchronizesBooksCache()
    {
        await using var context = new ComicsReaderTestContext(refreshPeriod: TimeSpan.Zero, copyBooksToCache: true);
        context.AddBook("book1.cbz", pageCount: 2);

        await context.CatalogIndexerService.Reindex();

        var sourceBookPath = context.CatalogService.GetBookPath(new CatalogItemPath("book1.cbz"));
        var cachedBookPath = context.BooksCachePath / "book1.cbz";
        Assert.True(File.Exists(cachedBookPath));
        Assert.Equal(new FileInfo(sourceBookPath).Length, new FileInfo(cachedBookPath).Length);

        var extraBookPath = context.BooksCachePath / "extra.cbz";
        extraBookPath.CreateParentDirectory();
        File.WriteAllBytes(extraBookPath, [1, 2, 3, 4]);

        context.AddBook("book1.cbz", pageCount: 4);
        context.AddBook("book2.cbz", pageCount: 1);

        await context.CatalogIndexerService.Reindex();

        Assert.False(File.Exists(extraBookPath));
        Assert.True(File.Exists(context.BooksCachePath / "book2.cbz"));
        Assert.Equal(new FileInfo(sourceBookPath).Length, new FileInfo(cachedBookPath).Length);
    }

    [Fact]
    public async Task GetPageDataUsesBooksCacheWhenEnabled()
    {
        await using var context = new ComicsReaderTestContext(refreshPeriod: TimeSpan.Zero, copyBooksToCache: true);
        var bookPath = "book1.cbz";
        context.AddBook(bookPath, pageCount: 2);

        await context.CatalogIndexerService.Reindex();

        File.Delete(context.CatalogService.GetBookPath(new CatalogItemPath(bookPath)));

        var (_, data) = await context.GetPageData(bookPath, page: 0);
        Assert.NotEmpty(data);
    }

    [Fact]
    public async Task CreateCoverImageResizesToAvif()
    {
        await using var temporaryDirectory = TemporaryDirectory.Create();
        var outputPath = temporaryDirectory.FullPath / "cover.avif";

        using var input = new MemoryStream();
        using (var source = new Image<Rgba32>(1200, 1800, new Rgba32(200, 30, 30)))
        {
            source.Frames[0].Save(input, new JpegEncoder());
        }

        input.Position = 0;
        await CatalogIndexerService.CreateCoverImage(input, outputPath, TestContext.Current.CancellationToken);

        var info = Image.Identify(outputPath);
        Assert.Equal(ImageFormat.Avif, info.Format);
        Assert.Equal(400, info.Width);
        Assert.Equal(600, info.Height);
    }

    [Fact]
    public async Task CreateCoverImageDoesNotUpscale()
    {
        await using var temporaryDirectory = TemporaryDirectory.Create();
        var outputPath = temporaryDirectory.FullPath / "cover.avif";

        using var input = new MemoryStream(Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQAAAAA3bvkkAAAACklEQVR4AWNgAAAAAgABc3UBGAAAAABJRU5ErkJggg=="));
        await CatalogIndexerService.CreateCoverImage(input, outputPath, TestContext.Current.CancellationToken);

        var info = Image.Identify(outputPath);
        Assert.Equal(ImageFormat.Avif, info.Format);
        Assert.Equal(1, info.Width);
        Assert.Equal(1, info.Height);
    }
}
